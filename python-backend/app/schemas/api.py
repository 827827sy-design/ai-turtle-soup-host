from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    ok: bool
    app: str
    env: str
    has_ai_key: bool


class AuthRequest(BaseModel):
    password: str = ""


class AuthResponse(BaseModel):
    ok: bool
    disabled: bool = False


class SoupListItem(BaseModel):
    id: str
    slug: str
    title: str
    difficulty: str = ""
    mystery_type: str = "honkaku"
    summary: str = ""
    tags: list[str] = []


class SoupDetail(SoupListItem):
    surface: str
    facts: list[str] = []
    hints: list[str] = []
    profile: dict[str, Any] = {}


class UploadSoupRequest(BaseModel):
    slug: str | None = None
    source_text: str
    difficulty: str = ""
    mystery_type: str = "honkaku"
    tags: list[str] = []


class CreateRoomRequest(BaseModel):
    soup_id: str
    display_name: str = "房主"


class JoinRoomRequest(BaseModel):
    display_name: str = "玩家"


class PlayerState(BaseModel):
    id: str
    display_name: str
    role: str
    is_online: bool


class MessageState(BaseModel):
    id: int
    seq: int
    role: str
    action: str
    decision: str | None = None
    content: str
    player_id: str | None = None
    display_name: str | None = None
    created_at: datetime


class RoomResponse(BaseModel):
    room_id: str
    room_code: str
    player_id: str
    player_token: str
    role: str
    status: str
    game_id: str


class RoomSnapshot(BaseModel):
    room_id: str
    room_code: str
    status: str
    current_job_id: str | None = None
    soup: SoupDetail
    players: list[PlayerState]
    messages: list[MessageState]


class AskRequest(BaseModel):
    player_token: str
    question: str = Field(min_length=1)
    action: Literal["ask", "hint", "final", "reveal"] = "ask"


class ChatRequest(BaseModel):
    player_token: str
    content: str = Field(min_length=1, max_length=1200)


class RenamePlayerRequest(BaseModel):
    player_token: str
    display_name: str = Field(min_length=1, max_length=20)


class AskJobResponse(BaseModel):
    job_id: str
    status: str


class JobState(BaseModel):
    job_id: str
    status: str
    result: dict[str, Any] = {}
    error: str = ""


class HostDecision(BaseModel):
    decision: str
    reply: str
    debug_basis: str = ""
    question_card: dict[str, Any] = {}
    question_scope: dict[str, Any] = {}
    progress_delta: int = 0
    completion_rate: int = 0
    can_reveal: bool = False


class DebugLogItem(BaseModel):
    id: int
    job_id: str | None = None
    room_id: str | None = None
    game_id: str | None = None
    model: str
    status: str
    latency_ms: int
    error: str = ""
    created_at: datetime
