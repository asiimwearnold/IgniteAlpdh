// Usage (from your project folder): node fix-key.js path/to/your-app.private-key.pem
const fs = require("fs");
const { createPrivateKey } = require("crypto");

const file = process.argv[2];
if (!file) throw new Error("Give the path to the .pem file you downloaded from GitHub.");
const pem = fs.readFileSync(file, "utf8").replace(/\r/g, "").trim();
createPrivateKey(pem); // stops here if the file itself is not a valid key

const line = `GITHUB_APP_PRIVATE_KEY="${pem.replace(/\n/g, "\\n")}"`;
const env = fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "";
// Matches the old value whether it was quoted, on one line, or pasted across many lines.
const old = /^[ \t]*(?:export[ \t]+)?GITHUB_APP_PRIVATE_KEY[ \t]*=(?:[ \t]*"[^"]*"|[ \t]*'[^']*'|[ \t]*-----BEGIN[\s\S]*?-----END[^\r\n]*|[^\r\n]*)[^\r\n]*/gm;
const rest = env.replace(old, "").trimEnd();
fs.writeFileSync(".env.local", `${rest}${rest ? "\n" : ""}${line}\n`);
console.log("Private key saved to .env.local. Restart npm run dev.");