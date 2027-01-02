import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../dist/',import.meta.url));
async function walk(dir) {return (await Promise.all((await readdir(dir,{withFileTypes:true})).map(e=>e.isDirectory()?walk(path.join(dir,e.name)):path.join(dir,e.name)))).flat();}
const files = await walk(root);
const pages = files.filter(file=>file.endsWith('.html'));
let links = 0;
for (const file of pages) {
  const html = await readFile(file,'utf8');
  assert.equal((html.match(/<h1[ >]/g)||[]).length,1,`${file}: expected one h1`);
  assert.match(html,/<html lang="en">/);
  assert.match(html,/<meta name="description" content="[^"]+">/);
  assert.doesNotMatch(html,/<footer class="site-footer"/,`${file}: duplicate profile footer`);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  for (const [,ref] of html.matchAll(/(?:href|src)="([/#][^"]*)"/g)) {
    const [pathname,fragment] = ref.split('#');
    let target = pathname ? path.join(root,pathname) : file;
    if (pathname.endsWith('/')) target = path.join(target,'index.html');
    assert.ok((await stat(target)).isFile(),`${file}: missing ${pathname}`);
    if (fragment) {
      const linkedHtml = target === file ? html : await readFile(target,'utf8');
      assert.ok(linkedHtml.includes(`id="${fragment}"`),`${file}: broken link ${ref}`);
    }
    links++;
  }
  assert.doesNotMatch(html,/undefined|TODO|Lorem ipsum|<script (?:src|defer)/);
}
const config = JSON.parse(await readFile(new URL('../site.config.json',import.meta.url),'utf8'));
const origin = (process.env.SITE_URL || config.url).replace(/\/$/,'');
const home = await readFile(path.join(root,'index.html'),'utf8');
const cv = await readFile(path.join(root,'cv','index.html'),'utf8');
const schemaOf = html => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const homeSchema = schemaOf(home);
const person = homeSchema.mainEntity;
assert.equal(homeSchema['@type'],'ProfilePage');
assert.equal(homeSchema.dateModified,config.lastModified['/']);
assert.match(home,/<a href="\/research\/entanglement-distillation\/">[^<]+<\/a>/);
assert.equal(person['@type'],'Person');
if (origin) assert.equal(person['@id'],`${origin}/#person`);
for (const url of [config.scholar,config.orcid,config.umassProfile,config.cqnProfile,config.github,config.linkedin,config.wikidata]) {
  assert.ok(person.sameAs.includes(url),`Missing profile reference: ${url}`);
}
const cvSchema = schemaOf(cv);
assert.equal(cvSchema['@type'],'ProfilePage');
assert.equal(cvSchema.about['@id'],person['@id']);
assert.equal(cvSchema.mainEntity['@id'],person['@id']);
assert.equal(cvSchema.dateModified,config.lastModified['/cv/']);
assert.doesNotMatch(home,/<div class="links">/);
assert.equal((cv.match(/id="contact"/g)||[]).length,1);
const contact = cv.match(/<address id="contact"[^>]*>([\s\S]*?)<\/address>/);
assert.ok(contact && contact.index < cv.indexOf('id="education"'),'Contact must precede the CV sections');
assert.deepEqual([...cv.matchAll(/<section id="([^"]+)"/g)].map(m=>m[1]),
  ['education','research-experience','publications','talks','service']);
assert.deepEqual([...contact[1].matchAll(/href="([^"]+)"/g)].map(m=>m[1]),
  [`mailto:${config.email}`,config.scholar,config.orcid]);
assert.ok(contact[1].includes(`>${config.email}</a>`),'Email address must be visible');
const robots = await readFile(path.join(root,'robots.txt'),'utf8');
if (origin) {
  assert.ok(cv.includes(`rel="canonical" href="${origin}/cv/"`));
  assert.doesNotMatch(cv,/name="robots" content="noindex/);
  assert.ok(home.includes(`rel="canonical" href="${origin}/"`));
  assert.doesNotMatch(home,/name="robots" content="noindex"/);
  assert.ok(robots.includes(`Sitemap: ${origin}/sitemap.xml`));
  assert.match(robots,/User-agent: OAI-SearchBot\s+Allow: \/\s/);
  const sitemap = await readFile(path.join(root,'sitemap.xml'),'utf8');
  const routes = pages.filter(file=>path.basename(file)==='index.html')
    .map(file=>'/'+path.relative(root,file).split(path.sep).join('/').replace(/index\.html$/,''));
  assert.equal([...sitemap.matchAll(/<url>/g)].length,routes.length);
  for (const route of routes) {
    const date = config.lastModified[route];
    if (date) assert.equal(new Date(date).toISOString().slice(0,10),date);
    const stamp = date ? `<lastmod>${date}</lastmod>` : '';
    assert.ok(sitemap.includes(`<url><loc>${origin}${route}</loc>${stamp}</url>`),`Incorrect sitemap entry for ${route}`);
  }
} else {
  assert.match(home,/name="robots" content="noindex"/);
  assert.match(robots,/Disallow: \//);
  assert.doesNotMatch(home,/rel="canonical"/);
}
const papers = JSON.parse(await readFile(new URL('../content/publications.json',import.meta.url),'utf8'));
const cvPapers = cv.split('<section id="publications"')[1].split('</section>')[0];
assert.match(cvPapers,/<h2 id="h-publications">Publications<\/h2>\s*<div class="year-group">/);
assert.doesNotMatch(cvPapers,/pub-stats|pub-headings?|time-guide|First on arXiv|Title &amp; source/);
assert.equal(cvSchema.citation.length,papers.length);
const bySubmission = papers.toSorted((a,b)=>b.arxiv.localeCompare(a.arxiv));
const cvGroups = [...cvPapers.matchAll(/<h4 id="pub-([\d-]+)"[^>]*><time datetime="\1">[A-Z][a-z]{2}<\/time>[\s\S]*?<\/ol>/g)];
const cvOrder = cvGroups.flatMap(([group,month]) =>
  [...group.matchAll(/class="pub-title" href="([^"]+)"/g)].map(m=>[month,m[1]]));
assert.deepEqual(cvOrder,bySubmission.map(p=>[
  '20'+p.arxiv.slice(0,2)+'-'+p.arxiv.slice(2,4), `/publications/${p.slug}/`
]));
assert.equal(cvGroups.length,new Set(cvOrder.map(([month])=>month)).size);
const cvTalks = cv.split('<section id="talks"')[1].split('</section>')[0];
const {talks} = JSON.parse(await readFile(new URL('../content/academic.json',import.meta.url),'utf8'));
const talkGroups = [...cvTalks.matchAll(/<h4 id="talk-([\d-]+)"><time datetime="\1"[^>]*>[\s\S]*?<\/ol>/g)];
const talkDates = talkGroups.map(m=>m[1]);
assert.deepEqual(talkDates,[...new Set(talks.map(t=>t.date))]);
for (const [group,date] of talkGroups) {
  assert.ok(group.includes(`aria-labelledby="talk-year-${date.slice(0,4)} talk-${date}"`));
  const locations = [...group.matchAll(/<span class="place">([^<]+)<\/span>/g)].map(m=>m[1]);
  assert.deepEqual(locations,talks.filter(t=>t.date===date).map(t=>t.location));
}
for (const [section, dates] of [[cvPapers, cvGroups.map(m=>m[1])], [cvTalks, talkDates]]) {
  const years = [...section.matchAll(/<h3 id="\w+-year-(\d{4})"><time datetime="\1">\1<\/time>/g)].map(m=>m[1]);
  assert.deepEqual(years,[...new Set(dates.map(date=>date.slice(0,4)))]);
}
const publications = await readFile(path.join(root,'publications','index.html'),'utf8');
const research = await readFile(path.join(root,'research','index.html'),'utf8');
const equivalence = await readFile(path.join(root,'research','local-equivalence','index.html'),'utf8');
for (const html of [home,research]) assert.match(html,/href="\/research\/local-equivalence\/(?:#[^"]+)?"/);
assert.match(equivalence,/<h1>Local equivalence and CSS codes<\/h1>/);
assert.equal(schemaOf(publications)['@type'],'CollectionPage');
assert.doesNotMatch(publications + research,/class="(?:eyebrow|lead)"/);
assert.ok(research.includes('QuantumClifford.jl'));
const researchSchema = schemaOf(research);
assert.equal(researchSchema.dateModified,config.lastModified['/research/']);
assert.equal(researchSchema['@id'],researchSchema.url);
const topicPaths = ['local-equivalence','entanglement-distillation','sequence-control','graph-state-synthesis'];
assert.equal(researchSchema.hasPart.length,topicPaths.length);
const descriptions = new Set();
for (const slug of topicPaths) {
  const route = `/research/${slug}/`;
  const html = await readFile(path.join(root,route,'index.html'),'utf8');
  const topic = schemaOf(html);
  const part = researchSchema.hasPart.find(p=>p.url === topic.url);
  assert.ok(part && research.includes(`<h2><a href="${route}">${part.name}</a></h2>`),`Missing topic link: ${route}`);
  assert.deepEqual(part.about,topic.about);
  assert.equal(part['@id'],topic['@id']);
  assert.equal(topic.isPartOf['@id'],researchSchema['@id']);
  assert.equal(topic.dateModified,config.lastModified[route]);
  assert.doesNotMatch(html,/127\.0\.0\.1|localhost|\(preview\)|\.qa\//);
  if (origin) {
    assert.equal(topic['@id'],origin+route);
    assert.ok(html.includes(`rel="canonical" href="${topic.url}"`));
    assert.doesNotMatch(html,/noindex|nosnippet/);
  }
  const description = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(html.includes(`property="og:description" content="${description}"`));
  assert.equal(topic.description,description.replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&quot;', '"'));
  descriptions.add(description);
  const repos = [...html.matchAll(/href="(https:\/\/github\.com\/[^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual((topic.mentions || []).map(s=>s.codeRepository).sort(), [...new Set(repos)].sort());
  for (const software of topic.mentions || []) {
    assert.ok(topic.citation.some(p=>p.sameAs === software.isBasedOn),`Missing source for ${software.name}`);
  }
}
assert.equal(descriptions.size,topicPaths.length,'Duplicate topic descriptions');
async function checkCitations(html, route) {
  const schema = schemaOf(html);
  const paths = new Set([...html.matchAll(/href="(\/publications\/[a-z0-9-]+\/)(?:#[^"]*)?"/g)].map(m=>m[1]));
  if (schema['@type'] !== 'ScholarlyArticle') assert.ok(paths.size, `No papers linked in ${route}`);
  assert.equal(schema.citation?.length ?? 0,paths.size,`Mismatched citations in ${route}`);
  for (const ref of paths) {
    const article = schemaOf(await readFile(path.join(root,ref,'index.html'),'utf8'));
    const cited = schema.citation.find(c => c.name === article.name);
    assert.equal(cited?.sameAs,article.sameAs);
    assert.equal(cited['@type'],article['@type']);
    assert.equal(cited['@id'],article['@id']);
    assert.equal(cited.datePublished,article.datePublished);
    assert.deepEqual(cited.author.map(a=>a.name),article.author.map(a=>a.name));
    assert.equal(cited.author.find(a=>a.name===config.name)['@id'],person['@id']);
  }
}
await checkCitations(home,'/');
await checkCitations(publications,'/publications/');
await checkCitations(cv,'/cv/');
for (const file of pages.filter(file => file.startsWith(path.join(root,'research') + path.sep))) {
  const html = await readFile(file,'utf8');
  const schema = schemaOf(html);
  assert.equal(schema.author['@id'],person['@id']);
  assert.ok(schema.about.length && schema.about.every(topic => topic.name && topic['@type'] === 'Thing'));
  await checkCitations(html,file);
}
assert.equal(new Set(papers.map(p=>p.description)).size,papers.length,'Duplicate paper descriptions');
for (const p of papers) {
  const html = await readFile(path.join(root,'publications',p.slug,'index.html'),'utf8');
  assert.ok(p.description?.trim(),`Missing description for ${p.slug}`);
  const description = html.match(/<meta name="description" content="([^"]+)">/)[1];
  assert.ok(html.includes(`<meta property="og:description" content="${description}">`));
  if (origin) assert.ok(html.includes(`rel="canonical" href="${origin}/publications/${p.slug}/"`));
  for (const [,url] of html.matchAll(/<meta name="citation_pdf_url" content="([^"]+)">/g)) {
    assert.equal(new URL('.',url).href,`${origin}/publications/${p.slug}/`);
  }
  assert.equal((html.match(/name="citation_author"/g)||[]).length,p.authors.length);
  assert.doesNotMatch(html,/class="breadcrumb"|<h2>Related research<\/h2>| · Published<\/p>/);
  if (p.related) assert.ok(html.includes(`href="${p.related}"`),`Missing related work for ${p.slug}`);
  if (p.related?.startsWith('/cv/#')) {
    const id = p.related.split('#')[1];
    const lab = cv.split(`<li class="record" id="${id}">`)[1]?.split('</li>')[0];
    assert.ok(lab?.includes(`href="/publications/${p.slug}/"`),`Wrong CV research entry for ${p.slug}`);
  }
  assert.ok(html.includes(`content="${p.doi}"`));
  const citation = await readFile(path.join(root,'publications',p.slug,'citation.bib'),'utf8');
  assert.ok(citation.includes(p.authors.join(' and ')));
  const schema = schemaOf(html);
  const arxiv = `https://arxiv.org/abs/${p.arxiv}`;
  assert.ok(p.topics?.length && new Set(p.topics).size === p.topics.length, `Missing or duplicate topics for ${p.slug}`);
  assert.deepEqual(schema.about,p.topics.map(name=>({'@type':'Thing',name})));
  await checkCitations(html,p.slug);
  if (p.journal) {
    const year = p.date.slice(0,4);
    const row = cvPapers.split(`href="/publications/${p.slug}/"`)[1].split('</li>')[0];
    assert.ok(row.includes(`href="${schema.sameAs}"`) && row.includes(`<time datetime="${year}">(${year})</time>`));
  }
  assert.equal(schema.sameAs,p.journal ? `https://doi.org/${p.doi}` : arxiv);
  if (!p.journal) {
    const link = `href="${arxiv}">arXiv:${p.arxiv}</a>`;
    for (const page of [cv,publications,html]) {
      assert.ok(page.includes(link),`Missing direct arXiv link for ${p.slug}`);
    }
  }
  if (p.slug === 'lu-to-css' || p.slug === 'lc-to-css') {
    assert.ok(p.related.startsWith('/research/local-equivalence/'));
    assert.ok(equivalence.includes(`href="/publications/${p.slug}/"`));
    assert.ok(html.includes(`<p class="eyebrow">${p.tag}</p>`));
    const section = research.split('<article id="local-equivalence">')[1]?.split('</article>')[0];
    assert.ok(section?.includes(`id="${p.slug}"`),`Missing research anchor for ${p.slug}`);
    assert.ok(section.includes(`href="/publications/${p.slug}/"`),`Missing paper in local equivalence: ${p.slug}`);
    assert.ok(researchSchema.citation.some(c=>c.name===p.title && c.sameAs===arxiv),`Incorrect source for ${p.slug}`);
    assert.deepEqual(p.implementations.map(repo=>repo.language),['Python','Julia']);
    assert.equal(new Set(p.implementations.map(repo=>repo.url)).size,2);
    const item = publications.split(`href="/publications/${p.slug}/">Details</a>`)[1].split('</div>')[0];
    const codeLinks = [...item.matchAll(/<a href="(https:\/\/github\.com\/[^"]+)"[^>]*>([^<]+)<\/a>/g)];
    assert.deepEqual(codeLinks.map(([,href,label])=>[href,label]),p.implementations.map(r=>[r.url,r.language]));
    for (const {name, language, url} of p.implementations) {
      assert.ok(equivalence.includes(`href="${url}">${name}</a>`),`Missing implementation on the topic page: ${name}`);
      const label = `${name} (${language})`;
      for (const page of [html,research]) {
        assert.ok(page.includes(`href="${url}">${label}</a>`),`Incorrect repository link for ${name}`);
      }
    }
  }
  if (p.slug === 'lu-to-css') assert.ok(html.includes('href="/publications/lc-to-css/">LC-to-CSS test</a>'));
  if (p.implementations) {
    assert.ok(research.includes(`href="/publications/${p.slug}/"`),`Missing paper link for ${p.slug}`);
    assert.ok(html.includes(`<h2 id="example">${p.example.heading}</h2>`));
    assert.equal(schema.subjectOf.length,p.implementations.length);
    for (const {name, language, url} of p.implementations) {
      if (p.implementations.length === 1) {
        for (const page of [publications,html]) assert.ok(page.includes(`href="${url}">Code</a>`));
      }
      const software = schema.subjectOf.find(entry=>entry.name===name);
      assert.equal(software['@type'],'SoftwareSourceCode');
      assert.equal(software.codeRepository,url);
      assert.deepEqual(software.programmingLanguage,language);
      assert.equal(software.isBasedOn,schema.sameAs);
      assert.equal(software.author['@id'],person['@id']);
    }
  }
  assert.equal(schema['@type'],'ScholarlyArticle');
  assert.equal(schema.description,p.description);
  assert.deepEqual(schema.author.map(a=>a.name),p.authors);
  assert.equal(schema.author.find(a=>a.name===config.name)['@id'],person['@id']);
  assert.equal(schema.abstract,p.abstract);
  assert.equal(schema.creativeWorkStatus,p.status);
  assert.equal(schema.datePublished,p.date);
  if (p.journal) {
    assert.match(citation,/@article\{/);
    assert.match(html,/name="citation_journal_title"/);
    if (p.issue) {
      assert.equal(schema.isPartOf.issueNumber,p.issue);
      assert.ok(citation.includes(`number = {${p.issue}}`));
    } else {
      assert.doesNotMatch(citation,/^\s*number\s*=/m);
      assert.doesNotMatch(html,/name="citation_issue"/);
    }
    const volume = p.issue ? schema.isPartOf.isPartOf : schema.isPartOf;
    assert.equal(volume.volumeNumber,p.volume);
    assert.equal(volume.isPartOf.name,p.journal);
    assert.ok(citation.includes(`pages = {${(p.pages || p.articleNumber).replace('–','--')}}`));
  } else {
    assert.match(citation,/@misc\{/);
    assert.doesNotMatch(html,/name="citation_journal_title"/);
  }
}
console.log(`Verified ${pages.length} pages, ${links} local links/assets, anchors, JSON-LD, indexing mode, sitemap, and citations.`);
