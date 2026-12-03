import assert from "node:assert/strict";
import { test } from "vitest";
import { categoryList } from "../src/data/routeData.tsx";
import { mainRouteObj } from "../src/App.tsx";

function flattenPaths(routes: Array<Record<string, unknown>>): string[] {
    return routes.flatMap((route) => [
        String(route.path),
        ...flattenPaths((route.children as Array<Record<string, unknown>> | undefined) ?? []),
    ]);
}

test("every tool entry exposes the metadata used by the home page and search", () => {
    assert.ok(categoryList.length > 0);

    for (const entry of categoryList) {
        assert.ok(entry.labels.trim().length > 0, "labels must not be empty");
        assert.ok(entry.link.trim().length > 0, "link must not be empty");
        assert.ok(entry.desc.trim().length > 0, "description must not be empty");
        assert.ok(entry.categories.trim().length > 0, "category must not be empty");
        assert.ok(entry.tags.length > 0, "tags must not be empty");
        assert.equal(typeof entry.icon, "object");
        assert.equal(typeof entry.displayAtHome, "boolean");
        assert.equal(typeof entry.avaiableAtHome, "boolean");
        assert.equal(typeof entry.displayAtNav, "boolean");
    }
});

test("tool links and labels are unique", () => {
    const links = categoryList.map((entry) => entry.link);
    const labels = categoryList.map((entry) => entry.labels);

    assert.equal(new Set(links).size, links.length, "duplicate tool link");
    assert.equal(new Set(labels).size, labels.length, "duplicate tool label");
});

test("every tool is registered as a router path", () => {
    const routePaths = new Set(flattenPaths(mainRouteObj as Array<Record<string, unknown>>));

    for (const entry of categoryList) {
        assert.ok(routePaths.has(`/${entry.link}`), `missing route for /${entry.link}`);
    }
});

test("router exposes the expected static pages and no duplicate paths", () => {
    const routePaths = flattenPaths(mainRouteObj as Array<Record<string, unknown>>);
    const occurrences = new Map<string, number>();
    for (const path of routePaths) {
        occurrences.set(path, (occurrences.get(path) ?? 0) + 1);
    }
    const duplicates = [...occurrences.entries()].filter(([, count]) => count > 1);

    // Only "/" may appear twice: once as the layout wrapper and once as the index page.
    assert.deepEqual(
        duplicates.map(([path]) => path),
        ["/"],
        "unexpected duplicate router path",
    );
    assert.ok(routePaths.includes("/legal"));
    assert.equal(routePaths.length, categoryList.length + 3);
});
