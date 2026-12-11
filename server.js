const express = require("express");
const http = require("http");
const path = require("path");
const { randomUUID } = require("crypto");
const WebSocket = require("ws");

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: "/ws", maxPayload: 1024 * 1024 });
const PORT = process.env.PORT || 10000;
const PUBLIC_DIR = path.join(__dirname, "public");
const rooms = new Map();
const roomCodes = new Map(); // short invite code -> room topic
const clients = new Map(); // ws -> { playerId, topic }
const MAX_ROOMS = 500;

app.disable("x-powered-by");
app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));
app.get("/health", (_req, res) => res.status(200).json({
  status: "ok", service: "cardhub", rooms: rooms.size,
  players: [...rooms.values()].reduce((total, room) => total + room.players.size, 0),
  connections: wss.clients.size
}));
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/ws")) return next();
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function roomInfo(room) {
  return {
    topic: room.topic, code: room.code, game: room.game, hostName: room.hostName,
    count: room.players.size, limit: room.limit, seen: Date.now()
  };
}
function lobby(event) {
  for (const ws of wss.clients) send(ws, { type: "lobbyEvent", event });
}
function announceRoom(room, type = "update") {
  lobby({ type, room: roomInfo(room) });
}
function roomBroadcast(room, payload, exceptId) {
  for (const [ws, client] of clients) {
    if (client.topic === room.topic && client.playerId !== exceptId) {
      send(ws, { type: "roomMessage", payload });
    }
  }
}
function broadcastRoster(room) {
  const message = {
    type: "roomRoster", topic: room.topic, host: room.host,
    players: [...room.players.values()]
  };
  for (const [ws, client] of clients) {
    if (client.topic === room.topic) send(ws, message);
  }
}
function removePlayer(ws, notify = true) {
  const client = clients.get(ws);
  if (!client) return;
  clients.delete(ws);
  const room = rooms.get(client.topic);
  if (!room) return;
  room.players.delete(client.playerId);
  if (client.playerId === room.host) {
    announceRoom(room, "close");
    for (const [other, c] of clients) {
      if (c.topic === room.topic) {
        send(other, { type: "roomError", message: "Ведущий отключился. Комната закрыта." });
        clients.delete(other);
        other.close(1000, "Room closed");
      }
    }
    rooms.delete(room.topic);
    roomCodes.delete(room.code);
    return;
  }
  if (notify) roomBroadcast(room, {
    type: "disconnect", playerId: client.playerId, sender: "__server__"
  });
  if (room.players.size === 0) {
    rooms.delete(room.topic);
    roomCodes.delete(room.code);
    announceRoom(room, "close");
  } else {
    broadcastRoster(room);
    announceRoom(room, "update");
  }
}
function safeText(value, max = 32) {
  return String(value || "").replace(/[<>]/g, "").trim().slice(0, max) || "Игрок";
}

wss.on("connection", (ws) => {
  clients.set(ws, { playerId: randomUUID(), topic: null });
  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg.type !== "string") return;
    const client = clients.get(ws);
    if (!client) return;

    if (msg.type === "lobbySnapshot") {
      send(ws, { type: "lobbySnapshot", rooms: [...rooms.values()].map(roomInfo) });
      return;
    }
    if (msg.type === "createRoom") {
      const r = msg.room;
      if (!r || typeof r.topic !== "string" || !/^cardhub-[A-Z2-9]{20}$/.test(r.topic)) {
        send(ws, { type: "roomError", message: "Некорректный идентификатор комнаты." }); return;
      }
      const inviteCode = String(r.code || "").trim().toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(inviteCode)) {
        send(ws, { type: "roomError", message: "Некорректный код комнаты." }); return;
      }
      if (rooms.has(r.topic) || roomCodes.has(inviteCode) || rooms.size >= MAX_ROOMS) {
        send(ws, { type: "roomError", message: "Не удалось создать комнату. Попробуй ещё раз." }); return;
      }
      const host = String(r.host || "");
      const player = Array.isArray(r.players) ? r.players[0] : null;
      if (!host || !player || player.id !== host) {
        send(ws, { type: "roomError", message: "Не удалось определить ведущего." }); return;
      }
      const room = {
        topic: r.topic, code: inviteCode, game: ["durak", "uno", "twentyone"].includes(r.game) ? r.game : "durak",
        host, hostName: safeText(r.hostName || player.name), limit: Math.min(6, Math.max(2, Number(r.limit) || 6)),
        players: new Map([[host, { ...player, name: safeText(player.name, 18) }]])
      };
      rooms.set(room.topic, room);
      roomCodes.set(room.code, room.topic);
      client.playerId = host; client.topic = room.topic;
      announceRoom(room, "open");
      send(ws, { type: "roomJoined", topic: room.topic, code: room.code, game: room.game, host, players: [...room.players.values()] });
      return;
    }
    if (msg.type === "joinRoom") {
      const requestedCode = String(msg.code || "").trim().toUpperCase();
      const requestedTopic = String(msg.topic || "");
      const resolvedTopic = requestedTopic || roomCodes.get(requestedCode);
      const room = rooms.get(resolvedTopic);
      const p = msg.player;
      if (!room) { send(ws, { type: "roomError", message: "Комната уже закрыта." }); return; }
      if (!p || typeof p.id !== "string" || !p.id || room.players.has(p.id)) {
        send(ws, { type: "roomError", message: "Не удалось подключить игрока." }); return;
      }
      if (room.players.size >= room.limit) { send(ws, { type: "roomError", message: "Комната заполнена." }); return; }
      client.playerId = p.id; client.topic = room.topic;
      const player = { ...p, name: safeText(p.name, 18), avatar: typeof p.avatar === "string" && p.avatar.startsWith("data:image/") ? p.avatar.slice(0, 120000) : "" };
      room.players.set(p.id, player);
      send(ws, { type: "roomJoined", topic: room.topic, code: room.code, game: room.game, host: room.host, players: [...room.players.values()] });
      // Send the authoritative roster to every participant. This avoids relying
      // on a single join event being processed by the host browser.
      broadcastRoster(room);
      announceRoom(room, "update");
      return;
    }
    if (msg.type === "roomMessage") {
      const room = rooms.get(String(msg.topic || ""));
      if (!room || client.topic !== room.topic || !room.players.has(client.playerId)) return;
      const payload = msg.payload;
      if (!payload || typeof payload.type !== "string") return;
      const isHost = client.playerId === room.host;
      const hostMessages = new Set(["state", "notice", "full"]);
      const guestMessages = new Set(["hello", "action", "profile"]);
      if (isHost ? !hostMessages.has(payload.type) : !guestMessages.has(payload.type)) return;
      // The server, not the browser, determines the sender identity.
      payload.sender = client.playerId;
      if (payload.type === "action") payload.playerId = client.playerId;
      if (payload.type === "profile") {
        if (!payload.player || typeof payload.player !== "object") return;
        payload.player.id = client.playerId;
        payload.player.name = safeText(payload.player.name, 18);
        payload.player.avatar = typeof payload.player.avatar === "string" && payload.player.avatar.startsWith("data:image/") ? payload.player.avatar.slice(0, 120000) : "";
      }
      roomBroadcast(room, payload, client.playerId);
      return;
    }
    if (msg.type === "lobbyPublish") {
      const event = msg.event;
      if (!event || !["open", "update", "close"].includes(event.type)) return;
      const room = event.room && rooms.get(String(event.room.topic || ""));
      if (!room || room.host !== client.playerId || client.topic !== room.topic) return;
      if (event.type === "close") {
        announceRoom(room, "close");
      } else {
        room.hostName = safeText(event.room.hostName || room.hostName);
        announceRoom(room, event.type);
      }
      return;
    }
    if (msg.type === "leaveRoom") {
      if (client.topic && (!msg.topic || msg.topic === client.topic)) removePlayer(ws, true);
      // Keep the WebSocket connection reusable after leaving a room.
      clients.set(ws, { playerId: randomUUID(), topic: null });
      return;
    }
  });
  ws.on("close", () => removePlayer(ws, true));
  ws.on("error", () => removePlayer(ws, true));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
wss.on("connection", ws => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
});
server.listen(PORT, "0.0.0.0", () => console.log(`CardHub listening on ${PORT}`));
process.on("SIGTERM", () => {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, "Server shutting down");
  server.close(() => process.exit(0));
});
