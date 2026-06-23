import asyncio
import hmac
import json
import secrets
import string
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.db.database import AsyncSessionLocal, get_db
from app.models.entities import AiCallLog, AskJob, Game, Message, Room, RoomPlayer, Soup
from app.schemas.api import (
    AskJobResponse, AskRequest, AuthRequest, AuthResponse, ChatRequest, CreateRoomRequest, DebugLogItem,
    HealthResponse, HostDecision, JobState, JoinRoomRequest, MessageState, PlayerState, RenamePlayerRequest, RoomResponse,
    RoomSnapshot, SoupDetail, SoupListItem, UploadSoupRequest,
)
from app.services.ai_host import AiUnavailableError, ask_host
from app.services.case_profile import build_local_case_profile
from app.services.room_manager import room_connections
from app.services.soup_parser import parse_soup_document, slugify_title

router = APIRouter()
room_locks: dict[str, asyncio.Lock] = {}
job_runtime_ai: dict[str, dict[str, str]] = {}
auth_tokens: set[str] = set()
AUTH_COOKIE_NAME = "ts_auth"
AUTH_MAX_AGE_SECONDS = 60 * 60 * 24 * 7
CLIENT_API_KEY_HEADER = "x-deepseek-api-key"
CLIENT_MODEL_HEADER = "x-deepseek-model"

SettingsDep = Annotated[Settings, Depends(get_settings)]
DbDep = Annotated[AsyncSession, Depends(get_db)]


def runtime_ai_override(request: Request, default_model: str) -> dict[str, str]:
    override: dict[str, str] = {"model": default_model}
    api_key = str(request.headers.get(CLIENT_API_KEY_HEADER) or "").strip()
    model = str(request.headers.get(CLIENT_MODEL_HEADER) or default_model or "").strip()
    if api_key:
        override["api_key"] = api_key
    if model and len(model) <= 80:
        override["model"] = model
    return override


def apply_runtime_ai(settings: Settings, override: dict[str, str] | None) -> Settings:
    override = override or {}
    updates: dict[str, str] = {}
    if override.get("api_key"):
        updates["deepseek_api_key"] = override["api_key"]
    if override.get("model"):
        updates["deepseek_model"] = override["model"]
    return settings.model_copy(update=updates) if updates else settings


def parse_soup_or_400(source_text: str):
    try:
        return parse_soup_document(source_text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def is_access_authenticated(request: Request, settings: Settings) -> bool:
    if not settings.access_password:
        return True
    token = request.cookies.get(AUTH_COOKIE_NAME, "")
    return bool(token and token in auth_tokens)


@router.get("/health", response_model=HealthResponse)
async def health(settings: SettingsDep) -> HealthResponse:
    return HealthResponse(ok=True, app=settings.app_name, env=settings.app_env, has_ai_key=settings.has_ai_key)


@router.post("/auth", response_model=AuthResponse)
async def auth(payload: AuthRequest, response: Response, settings: SettingsDep) -> AuthResponse:
    if not settings.access_password:
        return AuthResponse(ok=True, disabled=True)

    if not hmac.compare_digest(str(payload.password or ""), settings.access_password):
        raise HTTPException(status_code=401, detail="访问密码不正确。")

    token = secrets.token_urlsafe(32)
    auth_tokens.add(token)
    response.set_cookie(
        key=AUTH_COOKIE_NAME,
        value=token,
        max_age=AUTH_MAX_AGE_SECONDS,
        httponly=True,
        samesite="lax",
        path="/",
    )
    return AuthResponse(ok=True)


@router.get("/config")
async def legacy_config(request: Request, settings: SettingsDep) -> dict:
    runtime_settings = apply_runtime_ai(settings, runtime_ai_override(request, settings.deepseek_ask_model))
    return {
        "model": settings.deepseek_model,
        "importModel": settings.deepseek_import_model,
        "askModel": settings.deepseek_ask_model,
        "baseUrl": settings.deepseek_base_url,
        "hasApiKey": runtime_settings.has_ai_key,
        "accessRequired": bool(settings.access_password),
        "authenticated": is_access_authenticated(request, settings),
    }


@router.get("/builtin-soups")
async def legacy_builtin_soups(db: DbDep) -> dict:
    result = await db.execute(
        select(Soup)
        .where(Soup.is_active == 1, Soup.source_type == "builtin")
        .order_by(Soup.created_at.asc())
    )
    return {
        "soups": [
            {
                "id": soup.slug,
                "title": soup.title,
                "difficulty": soup.difficulty,
                "mysteryType": mystery_type_meta(soup.mystery_type),
                "tags": soup.tags or [],
                "summary": soup.summary,
            }
            for soup in result.scalars()
        ]
    }


@router.get("/soups", response_model=list[SoupListItem])
async def list_soups(db: DbDep) -> list[SoupListItem]:
    result = await db.execute(select(Soup).where(Soup.is_active == 1).order_by(Soup.created_at.desc()))
    return [to_soup_list_item(soup) for soup in result.scalars()]


@router.get("/soups/{soup_id}", response_model=SoupDetail)
async def get_soup(soup_id: str, db: DbDep) -> SoupDetail:
    soup = await db.get(Soup, soup_id)
    if not soup or not soup.is_active:
        raise HTTPException(status_code=404, detail="没有找到这道汤。")
    return to_soup_detail(soup)


@router.post("/soups/upload", response_model=SoupDetail)
async def upload_soup(payload: UploadSoupRequest, db: DbDep) -> SoupDetail:
    parsed = parse_soup_or_400(payload.source_text)
    soup = Soup(
        slug=await ensure_unique_slug(db, payload.slug or slugify_title(parsed.title)),
        title=parsed.title,
        source_type="upload",
        difficulty=payload.difficulty,
        mystery_type=payload.mystery_type,
        tags=payload.tags,
        surface=parsed.surface,
        truth=parsed.truth,
        facts=parsed.facts,
        misleads=parsed.misleads,
        hints=parsed.hints,
        host_manual=parsed.host_manual,
        profile=build_local_case_profile(parsed),
    )
    db.add(soup)
    await db.commit()
    await db.refresh(soup)
    return to_soup_detail(soup)


@router.post("/start-builtin")
async def legacy_start_builtin(payload: dict, db: DbDep) -> dict:
    slug = str(payload.get("id") or "").strip()
    soup = await db.scalar(select(Soup).where(Soup.slug == slug, Soup.is_active == 1))
    if not soup:
        raise HTTPException(status_code=404, detail="没有找到这道内置海龟汤。")
    return await create_legacy_game_response(db, soup, source="builtin")


@router.post("/start")
async def legacy_start_uploaded(payload: dict, db: DbDep) -> dict:
    source_text = str(payload.get("sourceText") or payload.get("source_text") or "").strip()
    if not source_text:
        raise HTTPException(status_code=400, detail="请先上传或粘贴一份包含汤面和汤底的文本。")
    parsed = parse_soup_or_400(source_text)
    soup = Soup(
        slug=await ensure_unique_slug(db, slugify_title(parsed.title)),
        title=parsed.title,
        source_type="upload",
        difficulty="",
        mystery_type="honkaku",
        tags=[],
        surface=parsed.surface,
        truth=parsed.truth,
        facts=parsed.facts,
        misleads=parsed.misleads,
        hints=parsed.hints,
        host_manual=parsed.host_manual,
        profile=build_local_case_profile(parsed),
    )
    db.add(soup)
    await db.commit()
    await db.refresh(soup)
    return await create_legacy_game_response(db, soup, source="upload")


@router.post("/rooms", response_model=RoomResponse)
async def create_room(payload: CreateRoomRequest, db: DbDep) -> RoomResponse:
    soup = await db.get(Soup, payload.soup_id)
    if not soup:
        soup = await db.scalar(select(Soup).where(Soup.slug == payload.soup_id, Soup.is_active == 1))
    if not soup or not soup.is_active:
        raise HTTPException(status_code=404, detail="没有找到这道汤。")
    game = Game(soup_id=soup.id, status="playing")
    room = Room(code=await generate_unique_room_code(db), status="playing", game=game)
    player = RoomPlayer(
        room=room,
        player_token=secrets.token_urlsafe(32),
        display_name=payload.display_name.strip() or "房主",
        role="owner",
        is_online=1,
    )
    db.add_all([game, room, player])
    await db.flush()
    room.owner_player_id = player.id
    await db.commit()
    await db.refresh(room)
    await db.refresh(player)
    return RoomResponse(room_id=room.id, room_code=room.code, player_id=player.id, player_token=player.player_token, role=player.role, status=room.status, game_id=game.id)


@router.post("/rooms/{room_code}/join", response_model=RoomResponse)
async def join_room(room_code: str, payload: JoinRoomRequest, db: DbDep) -> RoomResponse:
    room = await get_room_by_code(db, room_code)
    player = RoomPlayer(room_id=room.id, player_token=secrets.token_urlsafe(32), display_name=payload.display_name.strip() or "玩家", role="player", is_online=1)
    db.add(player)
    await db.commit()
    await db.refresh(player)
    await room_connections.broadcast(room.id, "room.player_joined", {"player": to_player_state(player).model_dump()})
    return RoomResponse(room_id=room.id, room_code=room.code, player_id=player.id, player_token=player.player_token, role=player.role, status=room.status, game_id=room.game_id or "")


@router.get("/rooms/{room_code}/snapshot", response_model=RoomSnapshot)
async def room_snapshot(room_code: str, db: DbDep, player_token: str = Query("")) -> RoomSnapshot:
    room = await get_room_by_code(db, room_code)
    await require_player(db, room.id, player_token)
    return await build_room_snapshot(db, room.id)


@router.post("/rooms/{room_code}/rename", response_model=PlayerState)
async def rename_room_player(room_code: str, payload: RenamePlayerRequest, db: DbDep) -> PlayerState:
    room = await get_room_by_code(db, room_code)
    player = await require_player(db, room.id, payload.player_token)
    display_name = payload.display_name.strip()[:20]
    if not display_name:
        raise HTTPException(status_code=400, detail="昵称不能为空。")

    player.display_name = display_name
    await db.commit()
    await db.refresh(player)
    state = to_player_state(player)
    await room_connections.broadcast(room.id, "room.player_renamed", {"player": state.model_dump()})
    return state


@router.post("/rooms/{room_code}/chat", response_model=MessageState)
async def room_chat(room_code: str, payload: ChatRequest, db: DbDep) -> MessageState:
    room = await get_room_by_code(db, room_code)
    if not room.game_id:
        raise HTTPException(status_code=409, detail="房间还没有开局。")
    player = await require_player(db, room.id, payload.player_token)
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="请输入聊天内容。")

    message = await add_message(
        db,
        room_id=room.id,
        game_id=room.game_id,
        player_id=player.id,
        role="player",
        action="chat",
        decision=None,
        content=content,
        debug_basis="",
        meta={"kind": "chat"},
    )
    await db.commit()
    await db.refresh(message)
    state = to_message_state(message, player)
    await room_connections.broadcast(room.id, "message.created", {"message": state.model_dump(mode="json")})
    return state


@router.post("/rooms/{room_code}/ask", response_model=AskJobResponse)
async def ask_room(room_code: str, payload: AskRequest, request: Request, db: DbDep, settings: SettingsDep) -> AskJobResponse:
    room = await get_room_by_code(db, room_code)
    if not room.game_id:
        raise HTTPException(status_code=409, detail="房间还没有开局。")
    player = await require_player(db, room.id, payload.player_token)
    job = AskJob(room_id=room.id, game_id=room.game_id, player_id=player.id, question=payload.question.strip(), action=payload.action, status="queued")
    db.add(job)
    await db.flush()
    player_message = await add_message(
        db,
        room_id=room.id,
        game_id=room.game_id,
        player_id=player.id,
        role="player",
        action=job.action,
        decision=None,
        content=job.question,
        debug_basis="",
        meta={"jobId": job.id, "preSaved": True},
    )
    await db.commit()
    await db.refresh(job)
    await db.refresh(player_message)
    job_runtime_ai[job.id] = runtime_ai_override(request, settings.deepseek_ask_model)
    await room_connections.broadcast(room.id, "message.created", {"message": to_message_state(player_message, player).model_dump(mode="json")})
    asyncio.create_task(process_room_job(job.id))
    return AskJobResponse(job_id=job.id, status=job.status)


@router.post("/ask-jobs")
async def legacy_create_ask_job(payload: dict, request: Request, db: DbDep, settings: SettingsDep) -> dict:
    room_code, player_token = parse_legacy_session_id(str(payload.get("sessionId") or ""))
    question = str(payload.get("question") or "").strip()
    action = str(payload.get("action") or "ask").strip() or "ask"
    if not question:
        raise HTTPException(status_code=400, detail="请输入你要问主持人的问题。")
    room = await get_room_by_code(db, room_code)
    if not room.game_id:
        raise HTTPException(status_code=409, detail="房间还没有开局。")
    player = await require_player(db, room.id, player_token)
    job = AskJob(
        room_id=room.id,
        game_id=room.game_id,
        player_id=player.id,
        question=question,
        action=action,
        status="queued",
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)
    job_runtime_ai[job.id] = runtime_ai_override(request, settings.deepseek_ask_model)
    asyncio.create_task(process_room_job(job.id))
    return {"jobId": job.id, "status": job.status}


@router.get("/jobs/{job_id}", response_model=JobState)
async def get_job(job_id: str, db: DbDep) -> JobState:
    job = await db.get(AskJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="没有找到这个主持任务。")
    return JobState(job_id=job.id, status=job.status, result=job.result or {}, error=job.error or "")


@router.get("/ask-jobs/{job_id}")
async def legacy_get_ask_job(job_id: str, db: DbDep) -> dict:
    job = await db.get(AskJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="没有找到这个主持任务。")
    result = legacy_result_payload(job.result or {}) if job.status == "done" else {}
    return {"jobId": job.id, "status": job.status, "result": result, "error": job.error or ""}


@router.get("/debug/ai-calls", response_model=list[DebugLogItem])
async def ai_logs(db: DbDep, limit: int = Query(80, ge=1, le=300)) -> list[DebugLogItem]:
    result = await db.execute(select(AiCallLog).order_by(AiCallLog.created_at.desc()).limit(limit))
    return [
        DebugLogItem(id=item.id, job_id=item.job_id, room_id=item.room_id, game_id=item.game_id, model=item.model, status=item.status, latency_ms=item.latency_ms, error=item.error or "", created_at=item.created_at)
        for item in result.scalars()
    ]


@router.get("/debug/logs")
async def legacy_debug_logs(db: DbDep, limit: int = Query(80, ge=1, le=300), type: str = "ask") -> dict:
    entries: list[dict] = []

    if type in {"case_profile", "all"}:
        soup_result = await db.execute(
            select(Soup)
            .where(Soup.is_active == 1)
            .order_by(Soup.created_at.desc())
            .limit(limit)
        )
        entries.extend(debug_case_profile_entry(soup) for soup in soup_result.scalars())

    if type in {"ask", "all"}:
        result = await db.execute(
            select(AiCallLog, AskJob, Game, Soup, Room)
            .outerjoin(AskJob, AiCallLog.job_id == AskJob.id)
            .outerjoin(Game, AiCallLog.game_id == Game.id)
            .outerjoin(Soup, Game.soup_id == Soup.id)
            .outerjoin(Room, AiCallLog.room_id == Room.id)
            .order_by(AiCallLog.created_at.desc())
            .limit(limit)
        )
        entries.extend(
            debug_ask_entry(item, job, game, soup, room)
            for item, job, game, soup, room in result.all()
        )

    entries.sort(key=lambda item: item.get("at") or "", reverse=True)
    entries = entries[:limit]
    return {
        "entries": entries,
        "note": "Python 后端调试后台：展示问答裁判、模型原始输出、耗时和案件主持卡。",
    }


@router.websocket("/ws/rooms/{room_code}")
async def room_ws(websocket: WebSocket, room_code: str, player_token: str = Query("")) -> None:
    async with AsyncSessionLocal() as db:
        room = await get_room_by_code(db, room_code)
        player = await require_player(db, room.id, player_token)
        player.is_online = 1
        await db.commit()
    await room_connections.connect(room.id, websocket)
    try:
        await room_connections.broadcast(room.id, "room.player_online", {"player_id": player.id})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        room_connections.disconnect(room.id, websocket)
        async with AsyncSessionLocal() as db:
            fresh_player = await db.get(RoomPlayer, player.id)
            if fresh_player:
                fresh_player.is_online = 0
                await db.commit()
        await room_connections.broadcast(room.id, "room.player_offline", {"player_id": player.id})


async def process_room_job(job_id: str) -> None:
    runtime_override = job_runtime_ai.pop(job_id, {})
    async with AsyncSessionLocal() as db:
        job = await db.get(AskJob, job_id)
        if not job:
            return
        room_id = job.room_id
    lock = room_locks.setdefault(room_id, asyncio.Lock())
    async with lock:
        async with AsyncSessionLocal() as db:
            job = await db.get(AskJob, job_id)
            if not job or job.status not in {"queued", "running"}:
                return
            room = await db.get(Room, job.room_id)
            game = await db.get(Game, job.game_id)
            player = await db.get(RoomPlayer, job.player_id)
            if not room or not game or not player:
                return
            job.status = "running"
            room.current_job_id = job.id
            await db.commit()
            await room_connections.broadcast(room.id, "host.thinking", {"job_id": job.id, "question": job.question})
            existing_player_message = await db.scalar(
                select(Message)
                .where(
                    Message.room_id == room.id,
                    Message.player_id == player.id,
                    Message.action == job.action,
                    Message.content == job.question,
                )
                .order_by(Message.seq.desc())
                .limit(1)
            )
            if not existing_player_message or (existing_player_message.meta or {}).get("jobId") != job.id:
                player_message = await add_message(db, room_id=room.id, game_id=game.id, player_id=player.id, role="player", action=job.action, decision=None, content=job.question, debug_basis="", meta={"jobId": job.id})
                await db.commit()
                await db.refresh(player_message)
                await room_connections.broadcast(room.id, "message.created", {"message": to_message_state(player_message, player).model_dump(mode="json")})
            soup = await db.get(Soup, game.soup_id)
            history_result = await db.execute(select(Message).where(Message.room_id == room.id, Message.action != "chat").order_by(Message.seq.asc()).limit(80))
            history = list(history_result.scalars())
            settings = apply_runtime_ai(get_settings(), runtime_override)
            if job.action == "reveal":
                reply = f"汤底：\n{soup.truth}"
                host_message = await add_message(db, room_id=room.id, game_id=game.id, player_id=None, role="host", action=job.action, decision="reveal", content=reply, debug_basis="玩家选择放弃并揭晓汤底。", meta={"jobId": job.id})
                job.status = "done"
                job.result = {
                    "decision": "reveal",
                    "reply": reply,
                    "debug_basis": "玩家选择放弃并揭晓汤底。",
                    "question_card": {},
                    "question_scope": {},
                    "progress_delta": 0,
                    "completion_rate": 100,
                    "can_reveal": True,
                }
                game.can_reveal = 1
                await db.commit()
                await db.refresh(host_message)
                await room_connections.broadcast(room.id, "message.created", {"message": to_message_state(host_message, None).model_dump(mode="json")})
                await room_connections.broadcast(room.id, "job.done", {"job_id": job.id, "result": job.result})
                return
            try:
                mechanism_decision = build_mechanism_decision(soup, job.question, job.action)
                preset_hint = build_preset_hint_decision(soup, history) if job.action == "hint" else None
                ai_result = None
                decision = mechanism_decision or preset_hint
                if decision is None:
                    ai_result = await ask_host(settings=settings, soup=soup, history=history, question=job.question, action=job.action)
                    decision = ai_result.decision
                host_message = await add_message(db, room_id=room.id, game_id=game.id, player_id=None, role="host", action=job.action, decision=decision.decision, content=decision.reply, debug_basis=decision.debug_basis, meta={"jobId": job.id, "questionCard": decision.question_card, "questionScope": decision.question_scope})
                job.status = "done"
                job.result = decision.model_dump()
                if decision.completion_rate > game.completion_rate:
                    game.completion_rate = decision.completion_rate
                if decision.can_reveal:
                    game.can_reveal = 1
                if ai_result is not None:
                    db.add(AiCallLog(job_id=job.id, room_id=room.id, game_id=game.id, model=settings.deepseek_model, status="ok", latency_ms=ai_result.latency_ms, request_payload=ai_result.request_payload, response_payload=ai_result.response_payload))
                await db.commit()
                await db.refresh(host_message)
                await room_connections.broadcast(room.id, "message.created", {"message": to_message_state(host_message, None).model_dump(mode="json")})
                await room_connections.broadcast(room.id, "job.done", {"job_id": job.id, "result": job.result})
            except (AiUnavailableError, Exception) as exc:
                job.status = "error"
                job.error = str(exc)[:1000]
                db.add(AiCallLog(job_id=job.id, room_id=room.id, game_id=game.id, model=settings.deepseek_model, status="error", error=job.error))
                await db.commit()
                await room_connections.broadcast(room.id, "job.error", {"job_id": job.id, "error": job.error})
            finally:
                room.current_job_id = None
                await db.commit()


def build_mechanism_decision(soup: Soup, question: str, action: str) -> HostDecision | None:
    profile = soup.profile if isinstance(soup.profile, dict) else {}
    mechanism = profile.get("mechanism") if isinstance(profile.get("mechanism"), dict) else {}
    if mechanism.get("type") != "containsAnyCharacter":
        return None

    if action == "hint":
        return None

    text = str(question or "").strip()
    trigger_chars = [str(item) for item in (mechanism.get("triggerChars") or []) if str(item)]

    if action == "ask":
        hits = [item for item in trigger_chars if item in text]
        is_yes = bool(hits)
        return HostDecision(
            decision="yes" if is_yes else "no",
            reply=str(mechanism.get("yesReply" if is_yes else "noReply") or ("是。" if is_yes else "不是。")),
            debug_basis=(
                f"机制汤字符判定：玩家问题命中触发字 {format_zh_list(hits)}，按本汤机制回答是。"
                if is_yes
                else f"机制汤字符判定：玩家问题未命中触发字 {format_zh_list(trigger_chars)}，按本汤机制回答不是。"
            ),
            question_card={
                "type": "mechanism",
                "rawQuestion": text,
                "rule": "containsAnyCharacter",
                "triggerChars": trigger_chars,
                "hitChars": hits,
            },
            question_scope={
                "mode": "mechanism",
                "ordinaryQuestionUsesStoryFacts": False,
            },
            progress_delta=0,
            completion_rate=0,
            can_reveal=False,
        )

    if action == "final":
        target_name = str(mechanism.get("targetName") or "").strip()
        normalized = "".join(text.split())
        negative_tokens = [
            f"不是{target_name}",
            f"{target_name}不是",
            f"非{target_name}",
            f"没有{target_name}",
        ] if target_name else []
        is_negative = any(token in normalized for token in negative_tokens)
        is_correct = bool(target_name and target_name in normalized and not is_negative)
        return HostDecision(
            decision="final_correct" if is_correct else "final_wrong",
            reply=str(
                mechanism.get("finalCorrectReply" if is_correct else "finalWrongReply")
                or ("抓捕成功。" if is_correct else "抓捕失败。")
            ),
            debug_basis=(
                f"机制汤最终抓捕：玩家明确指认 {target_name}，与本局卧底一致。"
                if is_correct
                else f"机制汤最终抓捕：玩家没有明确正确指认 {target_name}。"
            ),
            question_card={
                "type": "mechanismFinal",
                "rawAnswer": text,
                "targetName": target_name,
                "negativeHit": is_negative,
            },
            question_scope={
                "mode": "final",
                "ordinaryQuestionUsesStoryFacts": False,
            },
            progress_delta=100 if is_correct else 0,
            completion_rate=100 if is_correct else 0,
            can_reveal=is_correct,
        )

    return None


def format_zh_list(items: list[str]) -> str:
    clean_items = [str(item) for item in items if str(item)]
    return "、".join(clean_items) if clean_items else "无"


def build_preset_hint_decision(soup: Soup, history: list[Message]) -> HostDecision | None:
    preset_hints = [str(item).strip() for item in (soup.hints or []) if str(item).strip()]
    if not preset_hints:
        return None

    prior_hints = [
        normalize_hint_text(message.content)
        for message in history
        if message.role == "host" and message.decision == "hint" and str(message.content or "").strip()
    ]
    prior_set = set(prior_hints)

    for index, hint in enumerate(preset_hints):
        normalized = normalize_hint_text(hint)
        if normalized and normalized not in prior_set:
            return HostDecision(
                decision="hint",
                reply=hint,
                debug_basis=f"使用本汤预置提示第 {index + 1} 条，已避开本局给过的提示。",
                question_card={},
                question_scope={},
                progress_delta=1,
                completion_rate=0,
                can_reveal=False,
            )

    return None


def normalize_hint_text(text: str) -> str:
    return "".join(str(text or "").split())


async def add_message(db: AsyncSession, *, room_id: str, game_id: str, player_id: str | None, role: str, action: str, decision: str | None, content: str, debug_basis: str, meta: dict) -> Message:
    seq_result = await db.execute(select(func.coalesce(func.max(Message.seq), 0)).where(Message.room_id == room_id))
    seq = int(seq_result.scalar_one()) + 1
    message = Message(room_id=room_id, game_id=game_id, player_id=player_id, seq=seq, role=role, action=action, decision=decision, content=content, debug_basis=debug_basis, meta=meta)
    db.add(message)
    await db.flush()
    return message


async def get_room_by_code(db: AsyncSession, room_code: str) -> Room:
    result = await db.execute(select(Room).where(Room.code == room_code.upper()))
    room = result.scalar_one_or_none()
    if not room:
        raise HTTPException(status_code=404, detail="房间不存在。")
    return room


async def require_player(db: AsyncSession, room_id: str, player_token: str) -> RoomPlayer:
    if not player_token:
        raise HTTPException(status_code=401, detail="缺少玩家凭证。")
    result = await db.execute(select(RoomPlayer).where(RoomPlayer.room_id == room_id, RoomPlayer.player_token == player_token))
    player = result.scalar_one_or_none()
    if not player:
        raise HTTPException(status_code=401, detail="玩家凭证无效。")
    return player


async def build_room_snapshot(db: AsyncSession, room_id: str) -> RoomSnapshot:
    result = await db.execute(select(Room).where(Room.id == room_id).options(selectinload(Room.players), selectinload(Room.game).selectinload(Game.soup)))
    room = result.scalar_one()
    messages_result = await db.execute(select(Message).where(Message.room_id == room.id).options(selectinload(Message.player)).order_by(Message.seq.asc()).limit(300))
    messages = list(messages_result.scalars())
    if not room.game or not room.game.soup:
        raise HTTPException(status_code=409, detail="房间还没有开局。")
    players = sorted(room.players, key=lambda player: (str(player.created_at or ""), player.id))
    return RoomSnapshot(room_id=room.id, room_code=room.code, status=room.status, current_job_id=room.current_job_id, soup=to_soup_detail(room.game.soup), players=[to_player_state(player) for player in players], messages=[to_message_state(message, message.player) for message in messages])


async def ensure_unique_slug(db: AsyncSession, slug: str) -> str:
    base = (slug or "soup")[:70]
    candidate = base
    index = 2
    while True:
        exists = await db.scalar(select(Soup.id).where(Soup.slug == candidate))
        if not exists:
            return candidate
        candidate = f"{base}-{index}"
        index += 1


async def generate_unique_room_code(db: AsyncSession) -> str:
    alphabet = string.ascii_uppercase + string.digits
    while True:
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        exists = await db.scalar(select(Room.id).where(Room.code == code))
        if not exists:
            return code


async def create_legacy_game_response(db: AsyncSession, soup: Soup, source: str) -> dict:
    game = Game(soup_id=soup.id, status="playing")
    room = Room(code=await generate_unique_room_code(db), status="playing", game=game)
    player = RoomPlayer(
        room=room,
        player_token=secrets.token_urlsafe(32),
        display_name="玩家",
        role="owner",
        is_online=1,
    )
    db.add_all([game, room, player])
    await db.flush()
    room.owner_player_id = player.id
    await db.commit()
    await db.refresh(room)
    await db.refresh(player)
    return {
        "sessionId": build_legacy_session_id(room.code, player.player_token),
        "title": soup.title,
        "surface": soup.surface,
        "difficulty": soup.difficulty,
        "mysteryType": mystery_type_meta(soup.mystery_type),
        "factsCount": len(soup.facts or []),
        "hintsCount": len(soup.hints or []),
        "hasHostManual": bool(soup.host_manual),
        "caseProfileReady": bool(soup.profile),
        "caseProfileSource": (soup.profile or {}).get("source", "none"),
        "source": source,
        "roomCode": room.code,
        "gameId": game.id,
    }


def build_legacy_session_id(room_code: str, player_token: str) -> str:
    return f"{room_code}:{player_token}"


def parse_legacy_session_id(session_id: str) -> tuple[str, str]:
    if ":" not in session_id:
        raise HTTPException(status_code=400, detail="会话格式不正确，请重新开局。")
    room_code, player_token = session_id.split(":", 1)
    return room_code.strip().upper(), player_token.strip()


def legacy_result_payload(result: dict) -> dict:
    return {
        "decision": result.get("decision") or "unknown",
        "reply": result.get("reply") or "",
        "debugBasis": result.get("debugBasis") or result.get("debug_basis") or "",
        "questionCard": result.get("questionCard") or result.get("question_card") or {},
        "questionScope": result.get("questionScope") or result.get("question_scope") or {},
        "progressDelta": result.get("progressDelta", result.get("progress_delta", 0)),
        "completionRate": result.get("completionRate", result.get("completion_rate", 0)),
        "canReveal": result.get("canReveal", result.get("can_reveal", False)),
        "demoMode": False,
    }


def mystery_type_meta(code: str) -> dict:
    if code == "henkaku":
        return {
            "code": "henkaku",
            "label": "变格",
            "explanation": "变格汤允许超自然、科幻、梦境、非现实身份或特殊世界观规则；玩家需要先盘出并接受这些特殊规则，再继续推理。",
        }
    return {
        "code": "honkaku",
        "label": "本格",
        "explanation": "本格汤的谜底遵守现实逻辑或题内明确给出的普通规则，玩家主要靠线索、因果和物理常识还原真相。",
    }


def to_soup_list_item(soup: Soup) -> SoupListItem:
    return SoupListItem(id=soup.id, slug=soup.slug, title=soup.title, difficulty=soup.difficulty, mystery_type=soup.mystery_type, summary=soup.summary, tags=soup.tags or [])


def to_soup_detail(soup: Soup) -> SoupDetail:
    return SoupDetail(**to_soup_list_item(soup).model_dump(), surface=soup.surface, facts=soup.facts or [], hints=soup.hints or [], profile=soup.profile or {})


def to_player_state(player: RoomPlayer) -> PlayerState:
    return PlayerState(id=player.id, display_name=player.display_name, role=player.role, is_online=bool(player.is_online))


def to_message_state(message: Message, player: RoomPlayer | None) -> MessageState:
    return MessageState(id=message.id, seq=message.seq, role=message.role, action=message.action, decision=message.decision, content=message.content, player_id=message.player_id, display_name=player.display_name if player else None, created_at=message.created_at)


def debug_case_profile_entry(soup: Soup) -> dict:
    return {
        "at": soup.created_at.isoformat() if soup.created_at else "",
        "type": "case_profile",
        "sessionId": soup.slug,
        "title": soup.title,
        "source": soup.source_type,
        "model": "",
        "action": "start",
        "question": "",
        "timing": None,
        "caseProfile": soup.profile or {},
        "modelResult": None,
        "checkedResult": None,
        "finalResult": None,
        "debugSummary": {
            "timing": None,
            "basis": {
                "relevantFacts": soup.facts or [],
                "relevantScopeRules": (soup.profile or {}).get("scopeRules") or [],
                "relevantJudgementRules": (soup.profile or {}).get("judgementRules") or [],
            },
            "notes": ["这是一条由题库生成的案件主持卡记录。"],
        },
    }


def debug_ask_entry(item: AiCallLog, job: AskJob | None, game: Game | None, soup: Soup | None, room: Room | None) -> dict:
    response = item.response_payload if isinstance(item.response_payload, dict) else {}
    parsed = parse_debug_model_content(response.get("content", ""))
    result_source = job.result if job and isinstance(job.result, dict) and job.result else parsed
    model_result = legacy_result_payload(parsed or result_source or {})
    final_result = legacy_result_payload(result_source or parsed or {})
    timing = debug_timing(item)
    question_card = final_result.get("questionCard") or model_result.get("questionCard") or {}
    question_scope = final_result.get("questionScope") or model_result.get("questionScope") or {}
    case_profile = soup.profile if soup and isinstance(soup.profile, dict) else {}
    question = job.question if job else extract_question_from_request(item.request_payload)
    notes = []
    if item.error:
        notes.append(item.error)
    elif item.status == "ok":
        notes.append("本次回答由模型基于汤底、案件主持卡和房间历史问答裁判。")
    if not final_result.get("debugBasis"):
        notes.append("模型没有返回额外依据摘要，可检查原始输出或补充提示词约束。")

    return {
        "at": item.created_at.isoformat() if item.created_at else "",
        "type": "ask_error" if item.status == "error" else "ask",
        "sessionId": room.code if room else (item.room_id or ""),
        "title": soup.title if soup else (item.room_id or "Python 后端"),
        "source": soup.source_type if soup else "",
        "model": item.model,
        "action": job.action if job else "ask",
        "question": question,
        "questionScope": question_scope,
        "questionCard": question_card,
        "timing": timing,
        "recentHistory": [],
        "modelResult": model_result,
        "modelScope": model_result.get("questionScope") or {},
        "checkedResult": final_result,
        "selfCheckResult": None,
        "selfCheckRounds": [],
        "selfCheckApplied": False,
        "finalResult": final_result,
        "preflightResult": None,
        "modelBasis": final_result.get("debugBasis") or model_result.get("debugBasis") or "",
        "repairApplied": False,
        "caseProfile": case_profile,
        "modelDebug": {
            "attempts": [debug_attempt(item, response)],
            "selfCheck": None,
            "selfCheckRounds": [],
        },
        "debugSummary": {
            "decision": final_result.get("decision") or model_result.get("decision") or "",
            "reply": final_result.get("reply") or model_result.get("reply") or "",
            "modelBasis": final_result.get("debugBasis") or model_result.get("debugBasis") or "",
            "timing": timing,
            "basis": {
                "questionCard": question_card,
                "questionScope": question_scope,
                "modelScope": model_result.get("questionScope") or {},
                "selfCheck": None,
                "selfCheckRounds": [],
                "relevantFacts": pick_relevant_texts(question, case_profile.get("facts") or [], 6),
                "relevantScopeRules": pick_relevant_texts(question, case_profile.get("scopeRules") or [], 4),
                "relevantJudgementRules": pick_relevant_texts(question, case_profile.get("judgementRules") or [], 4),
                "recentDecisions": [],
            },
            "notes": notes,
        },
    }


def parse_debug_model_content(content: str) -> dict:
    text = str(content or "").strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        return {}
    try:
        parsed = json.loads(text[start : end + 1])
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def debug_timing(item: AiCallLog) -> dict:
    completed_at = item.created_at
    started_at = completed_at - timedelta(milliseconds=item.latency_ms or 0) if completed_at else None
    return {
        "totalMs": item.latency_ms or 0,
        "totalSeconds": round((item.latency_ms or 0) / 1000, 2),
        "modelMs": item.latency_ms or 0,
        "modelSeconds": round((item.latency_ms or 0) / 1000, 2),
        "overheadMs": 0,
        "startedAt": started_at.isoformat() if started_at else "",
        "completedAt": completed_at.isoformat() if completed_at else "",
        "attempts": [
            {
                "attempt": "deepseek",
                "durationMs": item.latency_ms or 0,
                "finishReason": (item.response_payload or {}).get("finish_reason") if isinstance(item.response_payload, dict) else "",
            }
        ],
        "reviewLoop": {"disabled": True},
    }


def debug_attempt(item: AiCallLog, response: dict) -> dict:
    raw_content = response.get("content", "") if isinstance(response, dict) else ""
    message_keys = ["content"] if raw_content else []
    return {
        "attempt": "deepseek",
        "durationMs": item.latency_ms or 0,
        "responseId": response.get("id", "") if isinstance(response, dict) else "",
        "finishReason": response.get("finish_reason", "") if isinstance(response, dict) else "",
        "usage": response.get("usage") if isinstance(response, dict) else None,
        "messageKeys": message_keys,
        "hasHiddenReasoningKey": False,
        "rawContent": raw_content,
        "error": item.error or "",
    }


def extract_question_from_request(payload: dict) -> str:
    if not isinstance(payload, dict):
        return ""
    messages = payload.get("messages") if isinstance(payload.get("messages"), list) else []
    for message in reversed(messages):
        if message.get("role") == "user":
            content = str(message.get("content", ""))
            marker = "玩家输入："
            if marker in content:
                return content.split(marker, 1)[1].strip().splitlines()[0]
            return content.strip()
    return ""


def pick_relevant_texts(question: str, texts: list[str], limit: int) -> list[str]:
    tokens = tokenize_for_debug(question)
    if not tokens:
        return list(texts[:limit])
    scored = []
    for text in texts:
        clean = str(text or "").strip()
        if not clean:
            continue
        score = sum(1 for token in tokens if token and token in clean)
        if score:
            scored.append((score, clean))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [text for _, text in scored[:limit]]


def tokenize_for_debug(text: str) -> list[str]:
    raw = str(text or "")
    tokens = []
    current = []
    for char in raw:
        if char.isalnum() or "\u4e00" <= char <= "\u9fff":
            current.append(char)
            continue
        if current:
            tokens.append("".join(current))
            current = []
    if current:
        tokens.append("".join(current))
    expanded = []
    for token in tokens:
        expanded.append(token)
        if len(token) > 2 and any("\u4e00" <= char <= "\u9fff" for char in token):
            expanded.extend(token[index : index + 2] for index in range(len(token) - 1))
    return list(dict.fromkeys(expanded))
