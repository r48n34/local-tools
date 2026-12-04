/**
 * Single source of truth for how tools are grouped in the sidebar and on the
 * home page. Order matters: groups are rendered in the order declared here.
 *
 * Add a group here first, then reference it from a `routeData` entry, so a typo
 * in a category fails the type check instead of silently dropping a tool.
 */
export const categoryOrder = [
    "Utilities",
    "Images",
    "PDF",
    "Video & Audio",
    "QR",
    "Developers",
] as const;

export type CategoryName = (typeof categoryOrder)[number];

export type CategoryGroup<T> = {
    name: CategoryName;
    tools: T[];
};

/**
 * Groups tools by their `categories` field, following `categoryOrder` and
 * keeping the incoming order of tools inside each group. Empty groups are
 * omitted, so callers can filter first (e.g. `displayAtHome`).
 */
export function groupByCategory<T extends { categories: CategoryName }>(
    tools: readonly T[],
): CategoryGroup<T>[] {
    return categoryOrder
        .map((name) => ({
            name,
            tools: tools.filter((tool) => tool.categories === name),
        }))
        .filter((group) => group.tools.length > 0);
}
