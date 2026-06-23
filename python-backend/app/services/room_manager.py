from collections import defaultdict
from typing import Any

from fastapi import WebSocket


class RoomConnectionManager:
    def __init__(self) -> None:
        self._rooms: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, room_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._rooms[room_id].add(websocket)

    def disconnect(self, room_id: str, websocket: WebSocket) -> None:
        sockets = self._rooms.get(room_id)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self._rooms.pop(room_id, None)

    async def broadcast(self, room_id: str, event: str, payload: dict[str, Any]) -> None:
        sockets = list(self._rooms.get(room_id, set()))
        dead = []
        for socket in sockets:
            try:
                await socket.send_json({"event": event, "payload": payload})
            except RuntimeError:
                dead.append(socket)
        for socket in dead:
            self.disconnect(room_id, socket)


room_connections = RoomConnectionManager()
