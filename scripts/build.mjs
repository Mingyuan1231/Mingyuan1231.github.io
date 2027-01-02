import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { renderCv } from './academic-pages.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'dist');
const styleHash = createHash('sha256').update(await readFile(path.join(root, 'public/assets/style.css'))).digest('hex').slice(0, 12);
const stylesheet = `/assets/style.${styleHash}.css`;
const config = JSON.parse(await readFile(path.join(root, 'site.config.json'), 'utf8'));
const papers = JSON.parse(await readFile(path.join(root, 'content/publications.json'), 'utf8'));
const academic = JSON.parse(await readFile(path.join(root, 'content/academic.json'), 'utf8'));
const content = name => readFile(path.join(root, 'content', `${name}.html`), 'utf8');
const origin = (process.env.SITE_URL || config.url).replace(/\/$/, '');
if (process.env.CI && !origin) throw new Error('Set the confirmed site URL before publishing.');
if (origin && (new URL(origin).protocol !== 'https:' || new URL(origin).pathname !== '/')) {
  throw new Error('SITE_URL must be an HTTPS origin, without a project subpath.');
}
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const absolute = route => origin ? `${origin}${route}` : undefined;
const json = value => JSON.stringify(value).replace(/</g, '\\u003c');
const longDate = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month:'long', day:'numeric', year:'numeric', timeZone:'UTC' });
const person = {
  '@type':'Person', '@id': absolute('/#person'), name:config.name, alternateName:config.alternateName,
  url:absolute('/'), jobTitle:config.jobTitle, email:`mailto:${config.email}`,
  image:absolute('/assets/mingyuan-wang-portrait.png'),
  affiliation:{'@type':'CollegeOrUniversity',name:'University of Massachusetts Amherst',url:'https://www.umass.edu/',department:{'@type':'Organization',name:'Department of Physics',url:'https://www.umass.edu/physics/'}},
  sameAs:[config.github,config.scholar,config.orcid,config.umassProfile,config.cqnProfile,config.linkedin,config.wikidata],
  memberOf:[{'@type':'Organization',name:'Krastanov Lab',url:'https://lab.krastanov.org/'},{'@type':'Organization',name:'Center for Quantum Networks (NSF ERC)',url:config.cqn}],
  knowsAbout:['Quantum error correction','Stabilizer codes','CSS codes','Local Clifford equivalence','Local-unitary equivalence','Entanglement distillation','GHZ states','Graph states','Graph-state purification','Quantum networks','Distributed quantum computing','Fault-tolerant quantum computing','Stabilizer formalism','Clifford circuits','Combinatorial optimization'],
};
const routes = [];
const researchTopics = {
  '/research/': ['Quantum error correction', 'Local equivalence of stabilizer codes', 'CSS codes', 'Entanglement distillation', 'Stabilizer check order', 'Graph-state synthesis'],
  '/research/local-equivalence/': ['Stabilizer codes', 'CSS codes', 'Local Clifford equivalence', 'Local-unitary equivalence', 'Canonical purification', 'Transversal logical gates'],
  '/research/entanglement-distillation/': ['Entanglement distillation', 'GHZ states', 'Graph states', 'Local Clifford orbits', 'Local complementation'],
  '/research/sequence-control/': ['Partial graph-state distillation', 'Entanglement distillation', 'Stabilizer check order', 'PairMoment', 'Beam search'],
  '/research/graph-state-synthesis/': ['Graph-state synthesis', 'Fusion operations', 'Correlated errors', 'Entanglement distillation', 'Syndrome extraction'],
};

function publicationSource(p) {
  return p.journal ? `https://doi.org/${p.doi}` : arxivUrl(p);
}

function softwareSource(p, {name, language, url}) {
  return {
    '@type': 'SoftwareSourceCode', '@id': url, name, url,
    codeRepository: url, programmingLanguage: language,
    author: { '@type': 'Person', '@id': person['@id'], name: config.name },
    isBasedOn: publicationSource(p)
  };
}

const subjects = names => names.map(name => ({'@type':'Thing', name}));

// Only cite papers the reader can reach from the page's own text. Reuse the
// article's canonical identity and prefer its journal DOI once published.
function linkedPapers(body) {
  const links = new Set([...body.matchAll(/href="(\/publications\/[a-z0-9-]+\/)(?:#[^"]*)?"/g)].map(m => m[1]));
  return papers.filter(p => links.has(`/publications/${p.slug}/`)).map(p => ({
    '@type':'ScholarlyArticle', '@id':absolute(`/publications/${p.slug}/`),
    name:p.title, datePublished:p.date, sameAs:publicationSource(p),
    author:p.authors.map(name => name === config.name
      ? {'@type':'Person','@id':person['@id'],name} : {'@type':'Person',name})
  }));
}

function webPageSchema(route, title, description, body) {
  const page = {'@type':'WebPage', url:absolute(route), name:title, description};
  if (route === '/') {
    return {...page, '@type':'ProfilePage', name:`${config.name} — academic profile`,
      dateModified:config.lastModified[route], mainEntity:person, citation:linkedPapers(body)};
  }
  if (route === '/cv/') {
    return {
      ...page, '@type':'ProfilePage', dateModified:config.lastModified[route],
      mainEntity:{...person, alumniOf:{'@type':'CollegeOrUniversity',name:'Case Western Reserve University'}},
      about:{'@id':person['@id']}, citation:linkedPapers(body)
    };
  }
  if (route === '/publications/') {
    return {...page, '@type':'CollectionPage', about:person, citation:linkedPapers(body)};
  }
  const topics = researchTopics[route];
  if (!topics) return {...page, about:person};
  page['@id'] = page.url;
  page.dateModified = config.lastModified[route];
  if (route === '/research/') {
    page.hasPart = Array.from(body.matchAll(/<h2><a href="(\/research\/[a-z-]+\/)">([^<]+)<\/a><\/h2>/g),
      ([,path,name]) => ({'@type':'WebPage', '@id':absolute(path), url:absolute(path), name, about:subjects(researchTopics[path])}));
  } else {
    page.isPartOf = {'@type':'WebPage', '@id':absolute('/research/'), url:absolute('/research/'), name:'Research'};
    const software = papers.flatMap(p => (p.implementations || [])
      .filter(repo => body.includes(`href="${repo.url}"`))
      .map(repo => softwareSource(p,repo)));
    if (software.length) page.mentions = software;
  }
  return {...page, author:person, about:subjects(topics), citation:linkedPapers(body)};
}

function frame(route, title, description, body, extra = '', schema) {
  const nav = [['/','About'],['/research/','Research'],['/publications/','Publications'],['/cv/','CV & contact']];
  const active = route === '/' ? '/' : `/${route.split('/')[1]}/`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
${route === '/' && config.googleSiteVerification ? `<meta name="google-site-verification" content="${esc(config.googleSiteVerification)}">` : ''}
<meta name="author" content="Mingyuan Wang"><meta name="theme-color" content="#17232c">
${origin && route !== '/404.html' ? `<link rel="canonical" href="${esc(absolute(route))}"><meta property="og:url" content="${esc(absolute(route))}">` : '<meta name="robots" content="noindex">'}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${route.startsWith('/publications/') && route !== '/publications/' ? 'article' : 'website'}">
<meta property="og:site_name" content="Mingyuan Wang"><meta property="og:locale" content="en_US">
<link rel="icon" type="image/svg+xml" href="/assets/favicon.svg"><link rel="stylesheet" href="${stylesheet}">
${extra}<script type="application/ld+json">${json({'@context':'https://schema.org',...(schema || webPageSchema(route,title,description,body))})}</script>
</head><body><a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap header-inner"><a href="/" class="brand">Mingyuan Wang<span>.</span></a><nav aria-label="Main navigation">${nav.map(([url,label])=>`<a href="${url}"${active === url ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav></div></header>
<main id="main" class="wrap">${body}</main>
</body></html>\n`;
}
async function page(route,title,description,body,extra='',schema) {
  const relative = route.endsWith('/') ? `${route.slice(1)}index.html` : route.slice(1);
  const target = path.join(out,relative);
  await mkdir(path.dirname(target),{recursive:true});
  await writeFile(target,frame(route,title,description,body,extra,schema));
  if (route !== '/404.html') routes.push(route);
}
function authors(p) { return p.authors.map(a=>a===config.name ? `<strong>${esc(a)}</strong>` : esc(a)).join(', '); }
function paperStatus(p) {
  if (p.acceptedBy) return `Accepted for publication in ${p.acceptedBy}`;
  return p.submittedTo ? `${p.status} · submitted to ${p.submittedTo}` : p.status;
}
function publicationVenue(p) {
  if (!p.journal) return `arXiv:${p.arxiv}`;
  const issue = p.issue ? `(${esc(p.issue)})` : '';
  return `<em>${esc(p.journal)}</em> ${esc(p.volume)}${issue}, ${esc(p.pages || p.articleNumber)}`;
}
function arxivUrl(p) {
  return `https://arxiv.org/abs/${p.arxiv}`;
}
function arxivLink(p) {
  return `<a href="${arxivUrl(p)}">arXiv:${esc(p.arxiv)}</a>`;
}
function publicationReference(p, { linkPreprint = false } = {}) {
  const venue = linkPreprint && !p.journal ? arxivLink(p) : publicationVenue(p);
  return `${venue} (${p.date.slice(0,4)})`;
}
function resources(p, { onDetailPage = false } = {}) {
  const links = [];
  if (!onDetailPage) links.push(`<a href="/publications/${p.slug}/">Details</a>`);
  if (p.journal) links.push(`<a href="https://doi.org/${p.doi}">Journal</a>`);
  links.push(p.journal ? `<a href="${arxivUrl(p)}">arXiv</a>` : arxivLink(p));
  if (p.implementations?.length === 1) {
    links.push(`<a href="${esc(p.implementations[0].url)}">Code</a>`);
  } else if (p.implementations) {
    for (const { name, language, url } of p.implementations) {
      const label = onDetailPage ? `${name} (${language})` : language;
      const accessible = onDetailPage ? '' : ` aria-label="${esc(language)} code on GitHub for ${esc(name)}"`;
      links.push(`<a href="${esc(url)}"${accessible}>${esc(label)}</a>`);
    }
  }
  return `<div class="links">${links.join(' ')}</div>`;
}
function renderExample(example) {
  if (!example) return '';
  const text = esc(example.text).replace(/\[([^\]]+)\]\(\/publications\/([a-z0-9-]+)\/\)/g,
    '<a href="/publications/$2/">$1</a>');
  return `<h2 id="example">${esc(example.heading)}</h2><p>${text}</p>`;
}
function paperList(entries = papers) {
  return entries.map(p => {
    const note = p.acceptedBy ? paperStatus(p) : p.submittedTo ? `Submitted to ${p.submittedTo}` : '';
    const venue = p.journal ? publicationVenue(p) : esc(note);
    return `<article class="paper">
      <div class="paper-year">${p.date.slice(0,4)}</div>
      <div>
        <h3><a href="/publications/${p.slug}/">${esc(p.title)}</a></h3>
        <p class="authors">${authors(p)}</p>
        ${venue ? `<p class="publication-venue">${venue}</p>` : ''}
        <p class="summary">${esc(p.summary)}</p>
        ${resources(p)}
      </div>
    </article>`;
  }).join('');
}
function heading(title, intro='', kicker='') {
  const label = kicker ? `<p class="eyebrow">${esc(kicker)}</p>` : '';
  return `<div class="page-top">${label}<h1>${esc(title)}</h1>${intro ? `<p class="lead">${esc(intro)}</p>` : ''}</div>`;
}
function paperUrl(p) {
  return p.useArxivLink ? arxivUrl(p) : `https://doi.org/${p.doi}`;
}
function bib(p) {
  const acceptanceNote = p.acceptedBy ? `  note = {Accepted for publication in ${p.acceptedBy}},\n` : '';
  const issueField = p.issue ? `  number = {${p.issue}},\n` : '';
  const journalFields = p.journal ? `  journal = {${p.journal.replaceAll('&','\\&')}},\n  volume = {${p.volume}},\n${issueField}  pages = {${(p.pages || p.articleNumber).replace('–','--')}},\n` : '';
  return `@${p.journal ? 'article' : 'misc'}{wang${p.date.slice(0,4)}${p.slug.replaceAll('-','')},\n  title = {{${p.title}}},\n  author = {${p.authors.join(' and ')}},\n  year = {${p.date.slice(0,4)}},\n${journalFields}${acceptanceNote}  eprint = {${p.arxiv}},\n  archivePrefix = {arXiv},\n  primaryClass = {${p.primaryClass || 'quant-ph'}},\n  doi = {${p.doi}},\n  url = {${paperUrl(p)}}\n}\n`;
}

if (path.dirname(out) !== path.resolve(root) || path.basename(out) !== 'dist') throw new Error('Unsafe build directory.');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
await cp(path.join(root,'public'),out,{recursive:true});
await cp(path.join(root,'public/assets/style.css'),path.join(out,stylesheet.slice(1)));

await page('/', 'Mingyuan Wang | Quantum Information · UMass Amherst',
  'Mingyuan Wang (王明元) studies quantum error correction, local equivalence of stabilizer codes, CSS conversion and entanglement distillation of GHZ and graph states.',
  `<section class="hero"><div class="hero-heading"><p class="eyebrow">Quantum information</p><h1>Mingyuan Wang <span class="chinese" lang="zh">王明元</span></h1><p class="position">Physics PhD candidate · UMass Amherst</p></div><aside class="portrait-panel"><img class="portrait" src="/assets/mingyuan-wang-portrait.png" alt="Mingyuan Wang" width="248" height="302"></aside><div class="hero-body"><div class="about-introduction"><p class="intro">I am a Physics PhD candidate in the <a href="${config.umassProfile}">Department of Physics</a> at the <strong>University of Massachusetts Amherst</strong>, working with <a href="https://lab.krastanov.org/">Stefan Krastanov</a> in the <a href="${config.cqn}">Center for Quantum Networks</a> (NSF ERC). I study <strong>multipartite entanglement and quantum error correction</strong>.</p><p>I use the stabilizer formalism, graph theory, and optimization to design circuits that prepare and purify entangled states with noisy gates and limited resources.</p><p>With Stefan Krastanov, I developed the first polynomial-time algorithm for deciding whether <a href="/publications/lc-to-css/">local Clifford (LC) gates</a> can convert a stabilizer code to Calderbank–Shor–Steane (CSS) form. Allowing arbitrary single-qubit gates makes more conversions possible. In my work on <a href="/publications/lu-to-css/">local-unitary (LU) equivalence</a>, I proved that all CSS codes reachable from a given stabilizer code still belong to one LC class. I also showed how <a href="/research/local-equivalence/#logical-gates">switching between codes</a> can implement a logical gate.</p><p>With collaborators, I developed a constant-time update rule for <a href="/publications/ghz-preserving-gates/">GHZ-preserving gates</a> and used it to optimize <a href="/research/entanglement-distillation/">entanglement distillation</a> circuits. We extended this approach to <a href="/publications/graph-state-purification/">graph-state purification across local Clifford orbits</a>. I develop Julia software to simulate these protocols and explore circuit designs.</p><p>In <a href="/publications/sequence-dependence/">partial graph-state distillation</a>, I showed that changing the order of the same stabilizer checks can turn a loss of fidelity into a gain. I am now studying how the choice of fusion operations changes the errors on a graph state. For distributed fault-tolerant quantum computing, I want to design the resource state and the syndrome-extraction circuit together, taking into account which qubits can interact directly.</p><p>I also serve as <a href="${config.cqnProfile}">Engineering Workforce Development Liaison</a> on the CQN <a href="https://cqn-erc.arizona.edu/community/students">Student and Postdoc Leadership Council</a>.</p></div></div></section>`);

await page('/publications/','Publications | Mingyuan Wang','Papers and code by Mingyuan Wang on stabilizer codes, CSS conversion, and GHZ and graph-state distillation, with earlier work in materials physics and astronomy.',
  `${heading('Publications')}
  <section class="section"><div class="section-head"><h2>Preprints</h2></div>${paperList(papers.filter(p => p.status === 'Preprint'))}</section>
  <section class="section"><div class="section-head"><h2>Journal articles</h2></div>${paperList(papers.filter(p => p.journal || p.acceptedBy))}</section>`);

for (const p of papers) {
  const route = `/publications/${p.slug}/`;
  const issueMeta = p.issue ? `<meta name="citation_issue" content="${esc(p.issue)}">` : '';
  const journalMeta = p.journal ? `<meta name="citation_journal_title" content="${esc(p.journal)}"><meta name="citation_volume" content="${esc(p.volume)}">${issueMeta}<meta name="citation_firstpage" content="${esc(p.pages ? p.pages.split('–')[0] : p.articleNumber)}">${p.pages ? `<meta name="citation_lastpage" content="${esc(p.pages.split('–')[1])}">` : ''}` : '';
  const meta = `<meta name="citation_title" content="${esc(p.title)}">${p.authors.map(a=>`<meta name="citation_author" content="${esc(a)}">`).join('')}<meta name="citation_publication_date" content="${p.date.replaceAll('-','/')}"><meta name="citation_doi" content="${p.doi}"><meta name="citation_arxiv_id" content="${p.arxiv}">${journalMeta}`;
  const abstractSource = p.abstractSource ? ` (${esc(p.abstractSource)} version)` : '';
  const abstract = p.abstract ? `<h2 id="abstract">Abstract${abstractSource}</h2><p class="abstract">${esc(p.abstract)}</p>` : `<h2 id="summary">Research summary</h2><p>${esc(p.summary)}</p>`;
  const paperLink = paperUrl(p);
  const citationDoi = p.useArxivLink ? esc(p.doi) : `<a href="${paperLink}">${esc(p.doi)}</a>`;
  const publicationSchema = p.topics?.length ? {about:subjects(p.topics)} : {};
  const example = renderExample(p.example);
  const citations = linkedPapers(example);
  if (citations.length) publicationSchema.citation = citations;
  if (p.implementations) {
    publicationSchema.subjectOf = p.implementations.map(repo => softwareSource(p,repo));
  }
  if (p.journal) {
    const volume = {'@type':'PublicationVolume',volumeNumber:p.volume,isPartOf:{'@type':'Periodical',name:p.journal}};
    publicationSchema.isPartOf = p.issue ? {'@type':'PublicationIssue',issueNumber:p.issue,isPartOf:volume} : volume;
    publicationSchema.pagination = p.pages || p.articleNumber;
  } else {
    publicationSchema.isAccessibleForFree = true;
  }
  await page(route,`${p.title} | Mingyuan Wang`,p.description,
    `<div class="page-top paper-head">
      ${p.tag ? `<p class="eyebrow">${esc(p.tag)}</p>` : ''}
      <h1>${esc(p.title)}</h1>
      <p class="authors">${authors(p)}</p>
      <p class="paper-meta">${p.journal ? `${publicationVenue(p)} · ` : ''}<time datetime="${p.date}">${longDate(p.date)}</time>${p.journal ? '' : ` · ${esc(paperStatus(p))}`}</p>
      ${resources(p, { onDetailPage: true })}
    </div>
    <article class="prose">
      ${abstract}
      ${example}
      <h2 id="cite">Cite this work</h2>
      <p>${esc(p.authors.join(', '))}. <em>${esc(p.title)}</em>. ${publicationReference(p)}. ${citationDoi}.</p>
      ${p.related ? `<p><a href="${esc(p.related)}">${esc(p.relatedLabel)}</a></p>` : ''}
    </article>`,meta,
    {'@type':'ScholarlyArticle','@id':absolute(route),url:absolute(route),headline:p.title,name:p.title,author:p.authors.map(a=>a===config.name ? person : {'@type':'Person',name:a}),datePublished:p.date,description:p.description,...(p.abstract ? {abstract:p.abstract,...(p.abstractLicense ? {license:p.abstractLicense} : {})} : {}),creativeWorkStatus:p.status,identifier:[{'@type':'PropertyValue',propertyID:'DOI',value:p.doi},{'@type':'PropertyValue',propertyID:'arXiv',value:p.arxiv}],sameAs:publicationSource(p),...publicationSchema});
  await writeFile(path.join(out,route.slice(1),'citation.bib'),bib(p));
}

await page('/research/','Quantum Codes and Entanglement Distillation | Mingyuan Wang',
  'Mingyuan Wang studies local equivalence of stabilizer codes, conversion to CSS form, entanglement distillation of GHZ and graph states, and graph-state synthesis.',
  `${heading('Research')}${await content('research')}`);

await page('/research/local-equivalence/','Local Equivalence of Stabilizer Codes and CSS Form | Mingyuan Wang',
  'Mingyuan Wang explains why CSS codes in the same local-unitary orbit are local Clifford equivalent and how LC-to-CSS and LU-to-CSS conversion differ.',
  `${heading('Local equivalence and CSS codes','If two changes of local basis bring a code to CSS form, how different can the results be?')}${await content('local-equivalence')}`);

await page('/research/entanglement-distillation/','Entanglement Distillation: GHZ & Graph States | Mingyuan Wang',
  'Mingyuan Wang explains how entanglement distillation detects errors in GHZ and graph states and why the choice of graph within a local Clifford orbit matters.',
  `${heading('Entanglement distillation','How can a measurement on a copy we discard improve the state we keep?')}${await content('entanglement-distillation')}`);

await page('/research/sequence-control/','Check Order in Partial Graph-State Distillation | Mingyuan Wang',
  'Mingyuan Wang explains why stabilizer check order matters in partial graph-state distillation and how PairMoment uses pairwise error correlations to guide the search.',
  `${heading('Check order in partial graph-state distillation')}${await content('sequence-control')}`);

await page('/research/graph-state-synthesis/','Resource-Constrained Graph-State Synthesis | Mingyuan Wang',
  'Mingyuan Wang studies how fusion plans shape correlated errors in graph states and how these errors affect entanglement distillation and syndrome extraction.',
  `${heading('Resource-constrained graph-state synthesis')}${await content('graph-state-synthesis')}`);

const cvStyle = await readFile(path.join(root,'content/cv.css'),'utf8');
await page('/cv/','Academic CV & Contact | Mingyuan Wang','CV and contact information for Mingyuan Wang, Physics PhD candidate at UMass Amherst. Research on stabilizer codes and entanglement distillation, publications, and selected talks.',
  renderCv(academic, papers, {esc, config, arxivLink, publicationSource}), `<style>\n${cvStyle}</style>\n`);

await page('/404.html','Page Not Found | Mingyuan Wang','The requested page could not be found.',`${heading('Page not found','The page may have moved or the address may be incorrect.','404')}<div class="prose"><p><a href="/">Return to the homepage</a> or <a href="/publications/">browse publications</a>.</p></div>`);
await writeFile(path.join(out,'.nojekyll'),'');
await writeFile(path.join(out,'robots.txt'),origin ? `User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
if (origin) {
  const entries = routes.map(route => {
    const date = config.lastModified[route];
    const lastmod = date ? `<lastmod>${esc(date)}</lastmod>` : '';
    return `<url><loc>${esc(absolute(route))}</loc>${lastmod}</url>`;
  });
  await writeFile(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`);
}
console.log(`Built ${routes.length + 1} HTML pages into dist. ${origin ? `Canonical origin: ${origin}` : 'Local preview only: no production domain configured; indexing disabled.'}`);
