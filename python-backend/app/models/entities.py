import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.mysql import LONGTEXT
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def new_uuid() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Soup(Base, TimestampMixin):
    __tablename__ = "soups"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    title: Mapped[str] = mapped_column(String(160))
    source_type: Mapped[str] = mapped_column(String(40), default="builtin")
    difficulty: Mapped[str] = mapped_column(String(80), default="")
    mystery_type: Mapped[str] = mapped_column(String(40), default="honkaku")
    summary: Mapped[str] = mapped_column(Text, default="")
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    surface: Mapped[str] = mapped_column(LONGTEXT)
    truth: Mapped[str] = mapped_column(LONGTEXT)
    facts: Mapped[list[str]] = mapped_column(JSON, default=list)
    misleads: Mapped[list[str]] = mapped_column(JSON, default=list)
    hints: Mapped[list[str]] = mapped_column(JSON, default=list)
    host_manual: Mapped[str] = mapped_column(LONGTEXT, default="")
    profile: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[int] = mapped_column(Integer, default=1)

    games: Mapped[list["Game"]] = relationship(back_populates="soup")


class Game(Base, TimestampMixin):
    __tablename__ = "games"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    soup_id: Mapped[str] = mapped_column(String(36), ForeignKey("soups.id"), index=True)
    status: Mapped[str] = mapped_column(String(40), default="playing")
    completion_rate: Mapped[int] = mapped_column(Integer, default=0)
    can_reveal: Mapped[int] = mapped_column(Integer, default=0)

    soup: Mapped[Soup] = relationship(back_populates="games")
    room: Mapped["Room"] = relationship(back_populates="game", uselist=False)
    messages: Mapped[list["Message"]] = relationship(back_populates="game")


class Room(Base, TimestampMixin):
    __tablename__ = "rooms"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(12), unique=True, index=True)
    game_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("games.id"), nullable=True)
    owner_player_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(40), default="waiting")
    current_job_id: Mapped[str | None] = mapped_column(String(36), nullable=True)

    game: Mapped[Game | None] = relationship(back_populates="room")
    players: Mapped[list["RoomPlayer"]] = relationship(back_populates="room")
    messages: Mapped[list["Message"]] = relationship(back_populates="room")


class RoomPlayer(Base, TimestampMixin):
    __tablename__ = "room_players"
    __table_args__ = (
        UniqueConstraint("room_id", "player_token", name="uq_room_player_token"),
        Index("ix_room_players_room_role", "room_id", "role"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    room_id: Mapped[str] = mapped_column(String(36), ForeignKey("rooms.id"), index=True)
    player_token: Mapped[str] = mapped_column(String(80), index=True)
    display_name: Mapped[str] = mapped_column(String(80))
    role: Mapped[str] = mapped_column(String(40), default="player")
    is_online: Mapped[int] = mapped_column(Integer, default=0)

    room: Mapped[Room] = relationship(back_populates="players")
    messages: Mapped[list["Message"]] = relationship(back_populates="player")


class Message(Base, TimestampMixin):
    __tablename__ = "messages"
    __table_args__ = (
        UniqueConstraint("room_id", "seq", name="uq_messages_room_seq"),
        Index("ix_messages_room_created", "room_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    room_id: Mapped[str] = mapped_column(String(36), ForeignKey("rooms.id"), index=True)
    game_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("games.id"), nullable=True)
    player_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("room_players.id"), nullable=True)
    seq: Mapped[int] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(40))
    action: Mapped[str] = mapped_column(String(40), default="ask")
    decision: Mapped[str | None] = mapped_column(String(40), nullable=True)
    content: Mapped[str] = mapped_column(LONGTEXT)
    debug_basis: Mapped[str] = mapped_column(Text, default="")
    meta: Mapped[dict] = mapped_column(JSON, default=dict)

    room: Mapped[Room] = relationship(back_populates="messages")
    game: Mapped[Game | None] = relationship(back_populates="messages")
    player: Mapped[RoomPlayer | None] = relationship(back_populates="messages")


class AskJob(Base, TimestampMixin):
    __tablename__ = "ask_jobs"
    __table_args__ = (Index("ix_ask_jobs_room_status", "room_id", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    room_id: Mapped[str] = mapped_column(String(36), ForeignKey("rooms.id"), index=True)
    game_id: Mapped[str] = mapped_column(String(36), ForeignKey("games.id"), index=True)
    player_id: Mapped[str] = mapped_column(String(36), ForeignKey("room_players.id"), index=True)
    question: Mapped[str] = mapped_column(LONGTEXT)
    action: Mapped[str] = mapped_column(String(40), default="ask")
    status: Mapped[str] = mapped_column(String(40), default="queued")
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str] = mapped_column(Text, default="")


class AiCallLog(Base, TimestampMixin):
    __tablename__ = "ai_call_logs"
    __table_args__ = (Index("ix_ai_logs_game_created", "game_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("ask_jobs.id"), nullable=True)
    room_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("rooms.id"), nullable=True)
    game_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("games.id"), nullable=True)
    model: Mapped[str] = mapped_column(String(120), default="")
    status: Mapped[str] = mapped_column(String(40), default="ok")
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    request_payload: Mapped[dict] = mapped_column(JSON, default=dict)
    response_payload: Mapped[dict] = mapped_column(JSON, default=dict)
    error: Mapped[str] = mapped_column(Text, default="")
