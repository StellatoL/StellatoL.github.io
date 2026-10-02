import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// Import the browser helper without a browser or an additional test framework.
const source = readFileSync(
	new URL("../src/utils/list-filters.ts", import.meta.url),
	"utf8",
);
const compiled = ts.transpileModule(source, {
	compilerOptions: {
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.ESNext,
	},
}).outputText;
const { readListFilters, matchesListFilters } = await import(
	`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`
);
const note = {
	topics: ["c-programming", "embedded"],
	status: "growing",
	kind: "note",
	tags: ["C语言", "指针"],
	category: "C语言",
};
const filters = (query, dimensions) =>
	readListFilters(new URLSearchParams(query), dimensions);

test("repeated parameters use OR within a dimension and AND across dimensions", () => {
	assert.equal(
		matchesListFilters(
			note,
			filters(
				"topic=math-physics&topic=c-programming&status=growing&kind=note",
			),
		),
		true,
	);
	assert.equal(
		matchesListFilters(
			note,
			filters("topic=c-programming&status=inbox&kind=note"),
		),
		false,
	);
	assert.equal(
		matchesListFilters(note, filters("tag=缺少的标签&tag=指针&category=C语言")),
		true,
	);
	assert.equal(
		matchesListFilters(note, filters("tag=指针&category=STM32")),
		false,
	);
});

test("old C links normalize consistently for category and tag, retaining all repeated values", () => {
	const value = filters("tag=C&tag=C语言&category=C");
	assert.deepEqual(value.tag, ["C语言"]);
	assert.deepEqual(value.category, ["C语言"]);
	assert.equal(matchesListFilters(note, value), true);
	assert.equal(
		matchesListFilters({ ...note, tags: ["C"], category: "C" }, value),
		true,
	);
});

test("uncategorized links remain distinct from named category filters", () => {
	const empty = { ...note, category: "" };
	assert.equal(matchesListFilters(empty, filters("uncategorized=true")), true);
	assert.equal(matchesListFilters(note, filters("uncategorized=true")), false);
	assert.equal(
		matchesListFilters(empty, filters("uncategorized=true&category=C")),
		false,
	);
	assert.equal(matchesListFilters(note, filters("uncategorized=false")), true);
});

test("unknown filters yield an empty result while blank and unrelated query values are harmless", () => {
	assert.equal(
		matchesListFilters(note, filters("topic=does-not-exist")),
		false,
	);
	assert.equal(matchesListFilters(note, filters("topic=&tag=+")), true);
	assert.equal(
		matchesListFilters(
			note,
			filters("topic=embedded&tag=does-not-exist", ["topic", "status", "kind"]),
		),
		true,
	);
	assert.equal(matchesListFilters(note, filters("")), true);
});
