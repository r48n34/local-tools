import assert from "node:assert/strict";
import { afterEach, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";
import HomePage from "../src/pages/HomePage.tsx";
import { categoryList } from "../src/data/routeData.tsx";
import { groupByCategory } from "../src/data/toolGroups.ts";

afterEach(cleanup);

function renderHomePage() {
    return render(
        <HelmetProvider>
            <MantineProvider>
                <MemoryRouter>
                    <HomePage />
                </MemoryRouter>
            </MantineProvider>
        </HelmetProvider>,
    );
}

test("renders the hero section", () => {
    renderHomePage();

    assert.ok(screen.getByText(/Local Tools/));
    assert.ok(screen.getByText(/Collections of web based tools/));
});

test("renders one card per home-page tool", () => {
    const { container } = renderHomePage();
    const expected = categoryList.filter((entry) => entry.displayAtHome);

    const cards = [...container.querySelectorAll("a[href]")];

    assert.equal(cards.length, expected.length);
    expected.forEach((entry, index) => {
        const card = cards[index];
        assert.equal(card.getAttribute("href"), `/${entry.link}`);
        assert.ok(card.textContent?.includes(entry.labels), `missing label ${entry.labels}`);
        assert.ok(card.textContent?.includes(entry.desc), `missing description ${entry.desc}`);
    });
});

test("renders one tab per populated group, preceded by All", () => {
    const { container } = renderHomePage();
    const groups = groupByCategory(categoryList.filter((entry) => entry.displayAtHome));
    const expected = ["All", ...groups.map((group) => group.name)];

    const tabs = [...container.querySelectorAll("button[aria-pressed]")].map(
        (tab) => tab.textContent,
    );

    assert.deepEqual(tabs, expected);
});

test("filters cards down to the selected group", () => {
    const { container } = renderHomePage();

    fireEvent.click(screen.getByRole("button", { name: "PDF" }));

    const expected = categoryList.filter(
        (entry) => entry.displayAtHome && entry.categories === "PDF",
    );

    assert.deepEqual(
        [...container.querySelectorAll("a[href]")].map((card) => card.getAttribute("href")),
        expected.map((entry) => `/${entry.link}`),
    );
});

test("updates the document title through the helmet provider", () => {
    renderHomePage();

    assert.equal(document.title, "Home | Local Tools");
});
