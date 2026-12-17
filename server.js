const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

app.use(express.json({ limit: '50mb' }));
app.use(express.raw({ type: 'application/octet-stream', limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};       // room -> phone ws
const pcClients = {};   // room -> Set of pc ws

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room');

    if (role === 'phone') {
        rooms[room] = ws;
        console.log(`Phone joined room ${room}`);

        // সব PC-কে জানাও ফোন অনলাইন
        broadcastToPCs(room, 'PHONE_ONLINE');

        ws.on('message', (msg) => {
            const text = msg.toString();
            if (text === 'PING') {
                // heartbeat
                broadcastToPCs(room, 'PHONE_ONLINE');
            }
        });

        ws.on('close', () => {
            delete rooms[room];
            console.log(`Phone left room ${room}`);
            broadcastToPCs(room, 'PHONE_OFFLINE');
        });
    } else if (role === 'pc') {
        if (!pcClients[room]) pcClients[room] = new Set();
        pcClients[room].add(ws);
        console.log(`PC joined room ${room}`);

        // ফোন এখন আছে কিনা জানাও
        if (rooms[room]) {
            ws.send('PHONE_ONLINE');
        } else {
            ws.send('PHONE_OFFLINE');
        }

        ws.on('message', (msg) => {
            const text = msg.toString();
            // PC থেকে কমান্ড ফোনে পাঠাও
            if (rooms[room]) {
                rooms[room].send(text);
            }
        });

        ws.on('close', () => {
            if (pcClients[room]) pcClients[room].delete(ws);
        });
    }
});

function broadcastToPCs(room, message) {
    if (pcClients[room]) {
        pcClients[room].forEach(pc => {
            if (pc.readyState === WebSocket.OPEN) pc.send(message);
        });
    }
}

// ফাইল লিস্ট
app.get('/files', (req, res) => {
    try {
        const files = fs.readdirSync(UPLOAD_DIR).map(f => {
            const stats = fs.statSync(path.join(UPLOAD_DIR, f));
            return { name: f, size: stats.size, time: stats.mtime };
        });
        res.json(files);
    } catch (e) {
        res.json([]);
    }
});

// ফাইল আপলোড
app.post('/upload/:filename', (req, res) => {
    try {
        const filename = req.params.filename;
        const filePath = path.join(UPLOAD_DIR, filename);
        fs.writeFileSync(filePath, req.body);
        res.json({ ok: true, file: filename });
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

// ফাইল ডাউনলোড
app.get('/download/:filename', (req, res) => {
    const filePath = path.join(UPLOAD_DIR, req.params.filename);
    if (fs.existsSync(filePath)) {
        res.download(filePath);
    } else {
        res.status(404).send('Not found');
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ফোন স্ট্যাটাস চেক
app.get('/status/:room', (req, res) => {
    const room = req.params.room;
    res.json({ online: !!rooms[room] });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server on ${PORT}`));
