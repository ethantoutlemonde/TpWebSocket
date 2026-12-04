const express = require("express");
const path = require("path");

const app = express();

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/animateur", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "animateur.html"));
});

app.get("/config.js", (_req, res) => {
  const serverUrl = process.env.SERVER_URL || "http://localhost:3001";
  res.type("application/javascript").send(`window.APP_CONFIG = ${JSON.stringify({ SERVER_URL: serverUrl })};`);
});

app.get("/socket.io/socket.io.js", (_req, res) => {
  res.sendFile(path.join(__dirname, "node_modules", "socket.io-client", "dist", "socket.io.min.js"));
});

app.listen(3000);
