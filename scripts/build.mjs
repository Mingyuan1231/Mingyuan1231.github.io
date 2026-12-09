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
  memberOf:[{'@type':'Organization',name:'Krastanov Lab',url:'https://lab.krastanov.org/'},{'@type':'Organization',name:'Center for Quantum Networks (NSF ERC)',url:config.cqn}], knowsAbout:['Entanglement distillation','Quantum error correction','Graph-state purification','Quantum networks','Distributed quantum computing','Fault-tolerant quantum computing','Stabilizer formalism','Clifford circuits','Combinatorial optimization'],
};
const routes = [];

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
${extra}<script type="application/ld+json">${json({'@context':'https://schema.org',...(schema || {'@type':'WebPage',url:absolute(route),name:title,description,about:person})})}</script>
</head><body><a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap header-inner"><a href="/" class="brand">Mingyuan Wang<span>.</span></a><nav aria-label="Main navigation">${nav.map(([url,label])=>`<a href="${url}"${active === url ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav></div></header>
<main id="main" class="wrap">${body}</main>
<footer class="site-footer"><div class="wrap footer-inner"><p>Mingyuan Wang · University of Massachusetts Amherst</p><p><a href="mailto:${config.email}">Email</a> &nbsp; / &nbsp; <a href="${config.github}">GitHub</a> &nbsp; / &nbsp; <a href="${esc(config.scholar)}">Scholar</a> &nbsp; / &nbsp; <a href="${config.orcid}">ORCID</a> &nbsp; / &nbsp; <a href="${config.linkedin}">LinkedIn</a></p></div></footer></body></html>\n`;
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
function publicationReference(p) {
  if (!p.journal) return `arXiv:${p.arxiv} (${p.date.slice(0,4)})`;
  const issue = p.issue ? `(${esc(p.issue)})` : '';
  return `<em>${esc(p.journal)}</em> ${esc(p.volume)}${issue}, ${esc(p.pages || p.articleNumber)} (${p.date.slice(0,4)})`;
}
function resources(p,detail=false) {
  const journalPdf = p.journalPdf ? `<a href="${esc(p.journalPdf)}">Journal PDF</a>` : '';
  return `<div class="links">${detail ? '' : `<a href="/publications/${p.slug}/">Paper details</a>`}${p.journal ? `<a href="https://doi.org/${p.doi}">Journal article</a>` : ''}${journalPdf}<a href="https://arxiv.org/abs/${p.arxiv}">${p.journal ? 'Preprint' : 'arXiv'}</a><a href="https://arxiv.org/pdf/${p.arxiv}">${p.journal ? 'Preprint PDF' : 'PDF'}</a>${p.code ? `<a href="${p.code}">Code</a>` : ''}${p.archive ? `<a href="${p.archive}">Archived code</a>` : ''}<a href="/publications/${p.slug}/citation.bib" download>BibTeX</a></div>`;
}
function paperList(entries=papers) {
  return entries.map(p=>`<article class="paper"><div class="paper-year">${p.date.slice(0,4)}</div><div><h3><a href="/publications/${p.slug}/">${esc(p.title)}</a></h3><p class="authors">${authors(p)}</p><span class="tag">${esc(paperStatus(p))}</span><p class="publication-venue">${publicationReference(p)}</p><p class="summary">${esc(p.summary)}</p>${resources(p)}</div></article>`).join('');
}
function heading(kicker,title,intro='') {
  return `<div class="page-top"><p class="eyebrow">${kicker}</p><h1>${title}</h1>${intro ? `<p class="lead">${intro}</p>` : ''}</div>`;
}
function bib(p) {
  const acceptanceNote = p.acceptedBy ? `  note = {Accepted for publication in ${p.acceptedBy}},\n` : '';
  const issueField = p.issue ? `  number = {${p.issue}},\n` : '';
  const journalFields = p.journal ? `  journal = {${p.journal.replaceAll('&','\\&')}},\n  volume = {${p.volume}},\n${issueField}  pages = {${(p.pages || p.articleNumber).replace('–','--')}},\n` : '';
  return `@${p.journal ? 'article' : 'misc'}{wang${p.date.slice(0,4)}${p.slug.replaceAll('-','')},\n  title = {{${p.title}}},\n  author = {${p.authors.join(' and ')}},\n  year = {${p.date.slice(0,4)}},\n${journalFields}${acceptanceNote}  eprint = {${p.arxiv}},\n  archivePrefix = {arXiv},\n  primaryClass = {${p.primaryClass || 'quant-ph'}},\n  doi = {${p.doi}},\n  url = {https://doi.org/${p.doi}}\n}\n`;
}

if (path.dirname(out) !== path.resolve(root) || path.basename(out) !== 'dist') throw new Error('Unsafe build directory.');
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
await cp(path.join(root,'public'),out,{recursive:true});
await cp(path.join(root,'public/assets/style.css'),path.join(out,stylesheet.slice(1)));

await page('/', 'Mingyuan Wang | Quantum Information · UMass Amherst',
  'Mingyuan Wang, Physics PhD candidate at UMass Amherst, studies multipartite entanglement and quantum error correction for distributed quantum systems.',
  `<section class="hero"><div class="hero-heading"><p class="eyebrow">Quantum information</p><h1>Mingyuan Wang <span class="chinese" lang="zh">王明元</span></h1><p class="position">Physics PhD candidate · UMass Amherst</p></div><aside class="portrait-panel"><img class="portrait" src="/assets/mingyuan-wang-portrait.png" alt="Mingyuan Wang" width="248" height="302"></aside><div class="hero-body"><div class="about-introduction"><p class="intro">I am a Physics PhD candidate in the <a href="${config.umassProfile}">Department of Physics</a> at the <strong>University of Massachusetts Amherst</strong>, working with <a href="https://lab.krastanov.org/">Stefan Krastanov</a> in the <a href="${config.cqn}">Center for Quantum Networks</a> (NSF ERC). My research focuses on <strong>multipartite entanglement and quantum error correction</strong>, with the goal of developing resource-efficient protocols for distributed quantum systems and fault-tolerant architectures.</p><p>I study how to prepare and purify entangled quantum states when operations are noisy and resources are limited. I combine stabilizer and Clifford methods, graph theory, and optimization to find compact descriptions of quantum states and design efficient distillation circuits.</p><p>With collaborators, I developed methods for <a href="/publications/ghz-preserving-gates/">GHZ-preserving gates and optimized distillation</a>, and extended this approach to <a href="/publications/graph-state-purification/">graph-state purification across local Clifford orbits</a>. With Stefan Krastanov, I developed the <a href="/publications/lc-to-css/">first polynomial-time algorithm for local Clifford equivalence to CSS codes</a>. In <a href="/publications/lu-to-css/">my work on local-unitary equivalence</a>, I show that all CSS codes reachable from a stabilizer code by single-qubit unitaries belong to one local Clifford class, and give an algorithm to find a CSS representative whenever one exists. I also develop Julia software to simulate these protocols and explore circuit designs.</p><p>My current work studies sequence control under correlated noise and how graph-state construction shapes errors for downstream protocols. These questions motivate my longer-term interest in co-designing quantum resources, syndrome-extraction circuits, and hardware for distributed fault-tolerant systems.</p><p>I also serve as <a href="${config.cqnProfile}">Engineering Workforce Development Liaison</a> on the CQN <a href="https://cqn-erc.arizona.edu/community/students">Student and Postdoc Leadership Council</a>.</p></div><div class="links"><a class="button" href="/publications/">Publications</a><a href="/research/">Research</a><a href="/cv/">CV & contact</a><a href="mailto:${config.email}">Email</a></div></div></section>`,
  '',{'@type':'ProfilePage',name:'Mingyuan Wang — academic profile',url:absolute('/'),mainEntity:person});

await page('/publications/','Publications & Manuscripts | Mingyuan Wang','Publications, preprints, and a manuscript in preparation by Mingyuan Wang in quantum information, semiconductor heterostructures, and astronomical instrumentation.',
  `${heading('Research output','Publications & manuscripts','Work in quantum information, with earlier publications in condensed-matter physics and astronomical instrumentation.')}
  <section class="section"><div class="section-head"><h2>Preprints</h2></div>${paperList(papers.filter(p => p.status === 'Preprint'))}</section>
  <section class="section"><div class="section-head"><h2>Journal articles</h2></div>${paperList(papers.filter(p => p.journal || p.acceptedBy))}</section>
  <section class="section"><div class="section-head"><h2>Manuscript in preparation</h2></div>${academic.manuscripts.map(p => `<article class="manuscript-entry"><h3><a href="${p.url}">${esc(p.title)}</a></h3><p class="authors">${authors(p)}</p><span class="tag">${esc(p.status)}</span><p>I turn purification order into a practical control for suppressing correlated errors. PairMoment approximates correlated error dynamics with O(n²) moments, enabling efficient search that finds near-optimal candidate orders in exact-reference benchmarks.</p><a href="${p.url}">Research overview →</a></article>`).join('')}</section>`);

for (const p of papers) {
  const route = `/publications/${p.slug}/`;
  const issueMeta = p.issue ? `<meta name="citation_issue" content="${esc(p.issue)}">` : '';
  const pdfMeta = p.journalPdf ? `<meta name="citation_pdf_url" content="${esc(p.journalPdf)}">` : '';
  const journalMeta = p.journal ? `<meta name="citation_journal_title" content="${esc(p.journal)}"><meta name="citation_volume" content="${esc(p.volume)}">${issueMeta}${pdfMeta}<meta name="citation_firstpage" content="${esc(p.pages ? p.pages.split('–')[0] : p.articleNumber)}">${p.pages ? `<meta name="citation_lastpage" content="${esc(p.pages.split('–')[1])}">` : ''}` : '';
  const meta = `<meta name="citation_title" content="${esc(p.title)}">${p.authors.map(a=>`<meta name="citation_author" content="${esc(a)}">`).join('')}<meta name="citation_publication_date" content="${p.date.replaceAll('-','/')}"><meta name="citation_doi" content="${p.doi}"><meta name="citation_arxiv_id" content="${p.arxiv}">${journalMeta}`;
  const abstract = p.abstract ? `<h2 id="abstract">Abstract</h2><p class="abstract">${esc(p.abstract)}</p>` : `<h2 id="summary">Research summary</h2><p>${esc(p.summary)}</p>`;
  const publicationSchema = {};
  if (p.journal) {
    const volume = {'@type':'PublicationVolume',volumeNumber:p.volume,isPartOf:{'@type':'Periodical',name:p.journal}};
    publicationSchema.isPartOf = p.issue ? {'@type':'PublicationIssue',issueNumber:p.issue,isPartOf:volume} : volume;
    publicationSchema.pagination = p.pages || p.articleNumber;
  } else {
    publicationSchema.isAccessibleForFree = true;
  }
  await page(route,`${p.title} | Mingyuan Wang`,p.summary,
    `<div class="page-top paper-head"><p class="breadcrumb"><a href="/publications/">Publications</a> / ${p.date.slice(0,4)}</p><p class="eyebrow">${p.tag}</p><h1>${esc(p.title)}</h1><p class="authors">${authors(p)}</p><p class="paper-meta">${esc(paperStatus(p))}<br>${p.journal ? 'Published' : 'Preprint submitted'} ${longDate(p.date)} · <a href="https://doi.org/${p.doi}">DOI</a></p><p class="publication-venue">${publicationReference(p)}</p></div><article class="prose">${abstract}${resources(p,true)}<h2 id="cite">Cite this work</h2><p>${esc(p.authors.join(', '))}. <em>${esc(p.title)}</em>. ${publicationReference(p)}. <a href="https://doi.org/${p.doi}">${p.doi}</a>.</p><details><summary>BibTeX citation</summary><pre><code>${esc(bib(p))}</code></pre></details><a href="${route}citation.bib" download>Download BibTeX</a><h2>Related research</h2><p><a href="${p.related || '/research/entanglement-distillation/'}">${esc(p.relatedLabel || 'Entanglement distillation: from GHZ states to graph states')}</a></p></article>`,meta,
    {'@type':'ScholarlyArticle','@id':absolute(route),url:absolute(route),headline:p.title,name:p.title,author:p.authors.map(a=>a===config.name ? person : {'@type':'Person',name:a}),datePublished:p.date,description:p.summary,...(p.abstract ? {abstract:p.abstract,...(p.abstractLicense ? {license:p.abstractLicense} : {})} : {}),creativeWorkStatus:p.status,identifier:[{'@type':'PropertyValue',propertyID:'DOI',value:p.doi},{'@type':'PropertyValue',propertyID:'arXiv',value:p.arxiv}],sameAs:p.journal ? `https://doi.org/${p.doi}` : `https://arxiv.org/abs/${p.arxiv}`,...publicationSchema});
  await writeFile(path.join(out,route.slice(1),'citation.bib'),bib(p));
}

await page('/research/','Research | Mingyuan Wang','Mingyuan Wang’s research on multipartite entanglement and quantum error correction, with directions in distributed quantum systems and fault-tolerant circuit design.',
  `${heading('Quantum information','Research','Structure, noise, and finite resources in quantum information processing.')}${await content('research')}`);

await page('/research/entanglement-distillation/','Entanglement Distillation: GHZ & Graph States | Mingyuan Wang','GHZ-preserving gates, affine binary representations, and graph-state purification across local Clifford orbits, with papers and research software.',
  `${heading('Research overview','Entanglement distillation','Compact representations for multipartite quantum protocols.')}${await content('entanglement-distillation')}`);

await page('/research/sequence-control/','Partial Distillation & PairMoment Sequence Control | Mingyuan Wang','Sequence control for partial graph-state distillation under correlated noise. PairMoment uses an O(n²) state representation of single-vertex errors and pair correlations.',
  `${heading('Current research','Sequence control under correlated noise','Partial graph-state distillation and the PairMoment reduced model.')}${(await content('sequence-control')).replace('{{SEQUENCE_ABSTRACT}}',esc(academic.manuscripts[0].abstract))}`);

await page('/research/graph-state-synthesis/','Resource-Constrained Graph-State Synthesis | Mingyuan Wang','Ongoing research on reachable error distributions in graph-state synthesis using noisy resource states and fusion operations, with task-aware optimization goals.',
  `${heading('Current research','Resource-constrained graph-state synthesis','Shaping the errors seen by downstream quantum protocols.')}${await content('graph-state-synthesis')}`);

await page('/cv/','Academic CV & Contact | Mingyuan Wang','Mingyuan Wang, Physics PhD candidate at UMass Amherst: research experience, publications, manuscripts, talks, technical expertise, leadership, teaching, and contact.',
  `${heading('Background & contact','Academic profile','Physics PhD candidate · University of Massachusetts Amherst')}${renderCv(academic, papers, {esc, authors, paperStatus, publicationReference, config})}`);

await page('/404.html','Page Not Found | Mingyuan Wang','The requested page could not be found.',`${heading('404','Page not found','The page may have moved or the address may be incorrect.')}<div class="prose"><p><a href="/">Return to the homepage</a> or <a href="/publications/">browse publications</a>.</p></div>`);
await writeFile(path.join(out,'.nojekyll'),'');
await writeFile(path.join(out,'robots.txt'),origin ? `User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
if (origin) await writeFile(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${routes.map(route=>`<url><loc>${esc(absolute(route))}</loc><lastmod>${config.updated}</lastmod></url>`).join('')}</urlset>\n`);
console.log(`Built ${routes.length + 1} HTML pages into dist. ${origin ? `Canonical origin: ${origin}` : 'Local preview only: no production domain configured; indexing disabled.'}`);
