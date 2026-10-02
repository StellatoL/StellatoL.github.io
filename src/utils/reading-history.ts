export interface ReadingEntry {
	slug: string;
	progress: number;
	visited: number;
}
const key = "stellato:reading:v1";
export function readHistory(): ReadingEntry[] {
	try {
		const entries: unknown = JSON.parse(localStorage.getItem(key) || "[]");
		if (!Array.isArray(entries)) return [];
		return entries
			.filter(
				(entry): entry is ReadingEntry =>
					typeof entry?.slug === "string" &&
					/^[a-z0-9][a-z0-9-]*$/.test(entry.slug) &&
					Number.isFinite(entry.progress) &&
					Number.isFinite(entry.visited),
			)
			.slice(0, 5);
	} catch {
		return [];
	}
}
export function saveReading(slug: string, progress: number) {
	try {
		localStorage.setItem(
			key,
			JSON.stringify(
				[
					{
						slug,
						progress: Math.max(0, Math.min(1, progress)),
						visited: Date.now(),
					},
					...readHistory().filter((entry) => entry.slug !== slug),
				].slice(0, 5),
			),
		);
	} catch {}
}
export function clearHistory() {
	try {
		localStorage.removeItem(key);
	} catch {}
}
