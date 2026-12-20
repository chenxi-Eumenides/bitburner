import { AllPages } from "../pages";

export type DocumentationSearchKind = "doc" | "nsApi";

export type DocumentationSearchResult = {
  /** Canonical route path: "basic/reputation.md" for docs, "nsDoc/bitburner.ns.md" for NS API pages. */
  path: string;
  title: string;
  kind: DocumentationSearchKind;
  /** Context around the first content match, if the query matched the page body. */
  snippet: string | null;
};

type IndexedPage = {
  path: string;
  sourceKey: string;
  title: string;
  kind: DocumentationSearchKind;
  titleLower: string;
  pathLower: string;
  sourcePathLower: string;
  contentLower: string;
};

const MAX_CONTENT_HITS = 10;
const HEADING_REGEX = /^#{1,6}\s+(.+)$/m;

let cachedIndex: IndexedPage[] | null = null;

function cleanTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(content: string): string | null {
  const match = HEADING_REGEX.exec(content);
  if (!match) {
    return null;
  }
  const title = cleanTitle(match[1]);
  return title.length > 0 ? title : null;
}

function canonicalPathOf(sourceKey: string): string {
  if (sourceKey.startsWith("nsDoc/")) {
    return sourceKey;
  }
  // Remove the language directory (e.g. "en/"). Doc routes are language-independent and resolvePage() adds the
  // language prefix back.
  return sourceKey.replace(/^[^/]+\//, "");
}

function normalizeNsTitle(title: string): string {
  return title.replace(/\s+(interface|method|property|enum|class|type alias)$/i, "").trim();
}

function buildIndex(): IndexedPage[] {
  const pages: IndexedPage[] = [];
  for (const [sourceKey, content] of Object.entries(AllPages)) {
    // The NS API index page is just a table of contents and is not useful as a search result.
    if (sourceKey === "nsDoc/index.md") {
      continue;
    }
    const kind: DocumentationSearchKind = sourceKey.startsWith("nsDoc/") ? "nsApi" : "doc";
    const path = canonicalPathOf(sourceKey);
    const fallbackTitle = path.replace(/^nsDoc\//, "").replace(/\.md$/, "");
    let title = extractTitle(content) ?? fallbackTitle;
    if (kind === "nsApi") {
      title = normalizeNsTitle(title);
    }
    pages.push({
      path,
      sourceKey,
      title,
      kind,
      titleLower: title.toLowerCase(),
      pathLower: path.toLowerCase(),
      sourcePathLower: sourceKey.toLowerCase(),
      contentLower: content.toLowerCase(),
    });
  }
  return pages;
}

function getIndex(): IndexedPage[] {
  if (!cachedIndex) {
    cachedIndex = buildIndex();
  }
  return cachedIndex;
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let fromIndex = 0;
  while (count < MAX_CONTENT_HITS) {
    const index = haystack.indexOf(needle, fromIndex);
    if (index === -1) {
      break;
    }
    count++;
    fromIndex = index + needle.length;
  }
  return count;
}

function buildSnippet(content: string, needle: string): string | null {
  const lowerContent = content.toLowerCase();
  const index = lowerContent.indexOf(needle);
  if (index === -1) {
    return null;
  }
  const before = 36;
  const after = 84;
  const start = Math.max(0, index - before);
  const end = Math.min(content.length, index + needle.length + after);
  let snippet = content
    .slice(start, end)
    .replace(/\s+/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .trim();
  if (start > 0) {
    snippet = `…${snippet}`;
  }
  if (end < content.length) {
    snippet = `${snippet}…`;
  }
  return snippet;
}

type Candidate = {
  page: IndexedPage;
  score: number;
  titleOrPathScore: number;
  contentTerm: string | null;
};

/**
 * Search all documentation pages and NS API pages.
 *
 * The page index is built lazily and cached at module level. Only the final, limited result set gets its snippet
 * sliced so per-keystroke work stays small.
 */
export function searchDocumentation(rawQuery: string, limit = 12): DocumentationSearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (query.length === 0) {
    return [];
  }
  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) {
    return [];
  }

  const pages = getIndex();
  const candidates: Candidate[] = [];
  for (const page of pages) {
    let score = 0;
    let titleOrPathScore = 0;
    let contentTerm: string | null = null;
    let matchedAllTerms = true;

    for (const term of terms) {
      let termTitleOrPathScore = 0;
      if (page.titleLower === term) {
        termTitleOrPathScore += 5000;
      } else if (page.titleLower.startsWith(term)) {
        termTitleOrPathScore += 2500;
      } else if (page.titleLower.includes(term)) {
        termTitleOrPathScore += 1200;
      }

      if (page.pathLower === term || page.sourcePathLower === term) {
        termTitleOrPathScore += 4000;
      } else if (page.pathLower.includes(term)) {
        termTitleOrPathScore += 600;
      } else if (page.sourcePathLower.includes(term)) {
        termTitleOrPathScore += 400;
      }

      let contentScore = 0;
      if (page.contentLower.includes(term)) {
        const hits = countOccurrences(page.contentLower, term);
        // Keep content scores below title/path match scores so title/path hits rank first.
        contentScore = 200 + Math.min(hits, MAX_CONTENT_HITS) * 25;
        if (contentTerm === null) {
          contentTerm = term;
        }
      }

      if (termTitleOrPathScore === 0 && contentScore === 0) {
        matchedAllTerms = false;
        break;
      }
      titleOrPathScore += termTitleOrPathScore;
      score += termTitleOrPathScore + contentScore;
    }

    if (!matchedAllTerms) {
      continue;
    }
    if (terms.length > 1) {
      if (page.titleLower.includes(query)) {
        score += 800;
      }
      if (page.pathLower.includes(query)) {
        score += 500;
      }
      if (page.contentLower.includes(query)) {
        score += 300;
      }
    }
    candidates.push({ page, score, titleOrPathScore, contentTerm });
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      b.titleOrPathScore - a.titleOrPathScore ||
      a.page.title.length - b.page.title.length ||
      a.page.path.localeCompare(b.page.path),
  );

  return candidates.slice(0, limit).map(({ page, contentTerm }) => {
    const content = AllPages[page.sourceKey] ?? "";
    const snippetNeedle = page.contentLower.includes(query) ? query : contentTerm;
    const snippet = snippetNeedle ? buildSnippet(content, snippetNeedle) : null;
    return {
      path: page.path,
      title: page.title,
      kind: page.kind,
      snippet,
    };
  });
}
