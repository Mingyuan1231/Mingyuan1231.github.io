# Mingyuan Wang

Personal academic website: [mingyuanwang.org](https://mingyuanwang.org/).

Requires Node.js 22 or newer.

```sh
npm run build
npm run check
npm run preview
```

## Updating publications and search metadata

In `content/publications.json`, write a reader-facing `summary` for the list and a
distinct `description` for the article's search, social and structured metadata.
Keep the full author-written abstract, author order, DOI and publication date
aligned with the source. Use `abstractSource` when quoting a different version.
Link to the relevant research section with `related` and `relatedLabel`.

In `site.config.json`, update `lastModified` only for routes whose content,
metadata or links changed significantly. Use YYYY-MM-DD and omit the route
when its date is unknown. A paper's `date` is its publication or submission date.
