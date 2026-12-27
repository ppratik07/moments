/** The order, layouts and visibility of a book's pages, chosen by its owner. */
import type { PrismaClient } from "@prisma/client";
import { Arrangement, LAYOUT_IDS, LayoutId, contributorLayout, layoutsFor } from "./bookLayouts";
import { bookTexts, hasBookContent } from "./generateBookHtml";

export type PlanEntry = { id: string; layout: LayoutId; included: boolean };

/** Booth guests only give a name, which is saved as the signature. */
const contributorNameOf = (contribution: {
  fromBooth: boolean;
  signature: string;
  fillYourDetails: { first_name: string } | null;
}) =>
  contribution.fillYourDetails?.first_name ||
  (contribution.fromBooth && contribution.signature) ||
  "Anonymous";

/** Reads a plan from the database or a request, dropping anything malformed. */
export function cleanPlan(value: unknown): PlanEntry[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    if (typeof entry?.id !== "string" || seen.has(entry.id)) return [];
    seen.add(entry.id);
    const layout = LAYOUT_IDS.includes(entry.layout) ? (entry.layout as LayoutId) : "classic";
    return [{ id: entry.id, layout, included: entry.included !== false }];
  });
}

/** Planned pages in their order, then any that arrived after the plan was saved. */
export function applyPlan<T extends { id: string }>(pages: T[], plan: PlanEntry[]) {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const planned = plan.flatMap(({ id, layout, included }) => {
    const page = byId.get(id);
    byId.delete(id);
    return page ? [{ ...page, layout, included }] : [];
  });
  const added = [...byId.values()].map((page) => ({ ...page, layout: "classic" as LayoutId, included: true }));
  return [...planned, ...added];
}

/** All pages that have something to print, in book order. */
export async function loadBook(prisma: PrismaClient, projectId: string) {
  const [project, contributions] = await Promise.all([
    prisma.loginUser.findUnique({
      where: { id: projectId },
      select: { projectName: true, eventType: true, eventDescription: true, bookPlan: true, memoryPages: true },
    }),
    prisma.contribution.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        signature: true,
        fromBooth: true,
        fillYourDetails: {
          select: { first_name: true, relationship: true, ExcludeFromOnlineVersion: true },
        },
        pages: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            components: {
              select: { type: true, imageUrl: true, value: true, position: true, size: true, styles: true },
            },
          },
        },
      },
    }),
  ]);
  if (!project) return null;

  const pages = contributions.flatMap((contribution) =>
    contribution.pages.filter(hasBookContent).map((page) => {
      const photos = page.components.filter((c) => c.type === "photo" && c.imageUrl);
      const texts = bookTexts(page.components);
      const headingOnly = texts.length > 0 && texts.every((c) => c.type === "heading");
      const message = texts.map((c) => String(c.value).trim()).join("\n\n");
      return {
        id: page.id,
        contributionId: contribution.id,
        contributorName: contributorNameOf(contribution),
        relationship: contribution.fillYourDetails?.relationship ?? "",
        isPrivate: contribution.fillYourDetails?.ExcludeFromOnlineVersion ?? false,
        components: page.components,
        message,
        photos,
        layouts: layoutsFor({ photos, message, headingOnly, texts }),
        ownLayout: contributorLayout({ photos, message, headingOnly, texts }),
      };
    })
  );
  const plan = cleanPlan(project.bookPlan);
  return {
    projectName: project.projectName,
    occasion: [project.eventType, project.eventDescription].filter(Boolean).join(": "),
    isArranged: project.bookPlan !== null,
    memoryPages: project.memoryPages,
    pages: applyPlan(pages, plan).map((page) => ({
      ...page,
      // The page may have changed since its layout was chosen.
      layout: page.layouts[page.layout] ? page.layout : ("classic" as LayoutId),
    })),
  };
}

export type BookPage = NonNullable<Awaited<ReturnType<typeof loadBook>>>["pages"][number];

/** Null if the contributor's own layout cannot be worked out; the page is then simply stacked. */
export const arrangementOf = (page: BookPage): Arrangement | null =>
  page.layout === "classic" ? page.ownLayout : page.layouts[page.layout] ?? null;
