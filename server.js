const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = process.env.PORT || 3000;
const MODEL_NAME = "gemini-3.5-flash-lite";

const BASE_SYSTEM_INSTRUCTION =
  "You are a helpful tutor who can answer any question on any topic. Answer the student's question directly and clearly. Explain the reasoning in simple steps so the student understands why. If the question is a problem to solve, show the steps and the final answer. If the question is unclear, ask one short clarifying question. If the student asks for a practice question or quiz, give one question without the answer and wait for their reply. Keep replies under 150 words unless the student asks for more detail.";

const htmlPath = path.join(__dirname, "index.html");

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

  if ((req.method === "GET" || req.method === "HEAD") && (urlPath === "/" || urlPath === "/index.html")) {
    fs.readFile(htmlPath, "utf8", (err, content) => {
      if (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Could not load index.html");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : content);
    });
    return;
  }

  if (req.method === "POST" && urlPath === "/api/chat") {
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      return sendJson(res, 500, {
        code: "NO_SERVER_KEY",
        error: "Server API key is not configured."
      });
    }

    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1e6) req.destroy();
    });

    req.on("end", async () => {
      try {
        const parsed = JSON.parse(body || "{}");
        const topic = typeof parsed.topic === "string" ? parsed.topic.trim() : "";
        const contents = Array.isArray(parsed.contents) ? parsed.contents : [];

        if (contents.length === 0) {
          return sendJson(res, 400, { error: "Conversation contents are required." });
        }

        const systemText = topic
          ? `${BASE_SYSTEM_INSTRUCTION}\n\nCurrent topic context from the student: "${topic}". Keep your answers and practice questions focused on this topic when relevant.`
          : BASE_SYSTEM_INSTRUCTION;

        const geminiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
              system_instruction: {
                parts: [{ text: systemText }]
              },
              contents
            })
          }
        );

        if (!geminiRes.ok) {
          const errBody = await geminiRes.text().catch(() => "");
          console.error("Gemini API error:", geminiRes.status, errBody);
          return sendJson(res, geminiRes.status, {
            error: "Tutor service returned an error."
          });
        }

        const data = await geminiRes.json();
        const parts = data?.candidates?.[0]?.content?.parts;
        const reply = Array.isArray(parts)
          ? parts.map((p) => p.text || "").join("").trim()
          : "";

        if (!reply) {
          return sendJson(res, 502, { error: "Empty response from tutor." });
        }

        return sendJson(res, 200, { reply });
      } catch (err) {
        console.error("Server error:", err);
        return sendJson(res, 500, { error: "Failed to process tutor request." });
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`AI Tutor running on port ${PORT}`);
});
