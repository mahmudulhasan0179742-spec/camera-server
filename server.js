const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// ফাইল সেভ করার ফোল্ডার (Render সার্ভারে)
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

app.use(express.json({ limit: '50mb' }));
app.use(express.raw({ type: 'application/octet-stream', limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const rooms = {};

wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room');

    if (role === 'phone') {
        rooms[room] = ws;
        console.log(`Phone joined room ${room}`);
        ws.on('close', () => { delete rooms[room]; });
    } else if (role === 'pc') {
        ws.on('message', (msg) => {
            if (rooms[room]) rooms[room].send(msg.toString());
        });
    }
});

// ফাইল আপলোড রিসিভ
app.post('/upload/:filename', (req, res) => {
    try {
        const filename = req.params.filename;
        const filePath = path.join(UPLOAD_DIR, filename);
        fs.writeFileSync(filePath, req.body);
        console.log(`File saved: ${filename} (${req.body.length} bytes)`);
        res.json({ ok: true, file: filename });
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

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

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server on ${PORT}`));
