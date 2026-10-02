import fs from "node:fs";
import path from "node:path";

if (!process.env.XDG_CACHE_HOME) {
	process.env.XDG_CACHE_HOME = path.resolve(".tmp/font-cache");
	fs.mkdirSync(process.env.XDG_CACHE_HOME, { recursive: true });
}
const { default: sharp } = await import("sharp");

fs.mkdirSync("public/share", { recursive: true });
await sharp("public/images/st_w.png")
	.resize(256, 256)
	.webp({ quality: 82 })
	.toFile("public/images/avatar.webp");
// Preserve the original PNG. These soft, responsive derivatives are decorative.
for (const [name, width] of [
	["desktop", 2048],
	["mobile", 960],
]) {
	await sharp("public/images/background.png")
		.resize({ width, withoutEnlargement: true })
		.blur(2)
		.webp({ quality: 76 })
		.toFile(`public/images/background-${name}.webp`);
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#f7f8fa"/><rect x="64" y="64" width="1072" height="502" rx="24" fill="#fff" stroke="#dce3ec"/><path d="M944 145v112m-56-56h112m-96-40 80 80m0-80-80 80" stroke="#2563eb" stroke-width="3"/><circle cx="944" cy="201" r="84" fill="none" stroke="#dbeafe" stroke-width="2"/><text x="116" y="189" font-family="Arial,sans-serif" font-size="22" letter-spacing="5" fill="#2563eb">NOTES · IDEAS · CONNECTIONS</text><text x="110" y="330" font-family="Arial,sans-serif" font-size="88" font-weight="700" fill="#1f2937">Stellato’s Notes</text><text x="116" y="407" font-family="Arial,sans-serif" font-size="30" fill="#64748b">A growing field guide to learning and building.</text><path d="M116 465h968" stroke="#e2e8f0"/><text x="116" y="511" font-family="Arial,sans-serif" font-size="22" fill="#64748b">stellatol.github.io</text></svg>`;
await sharp(Buffer.from(svg)).png().toFile("public/share/default.png");
