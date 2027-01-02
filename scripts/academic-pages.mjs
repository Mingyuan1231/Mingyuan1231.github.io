const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', timeZone: 'UTC'
});

function monthLabel(date) {
  if (date.length === 4) return `<time datetime="${date}" aria-label="${date}, month unspecified">—</time>`;
  const label = monthFormatter.format(new Date(date + '-01T00:00:00Z'));
  return `<time datetime="${date}">${label}</time>`;
}

function byYearAndMonth(entries, dateOf, prefix, renderItem, guideId) {
  const groups = Map.groupBy(entries, entry => dateOf(entry).slice(0,4));
  const guide = guideId ? ` aria-describedby="${guideId}"` : '';
  return Array.from(groups, ([year, items]) => {
    const id = `${prefix}-year-${year}`;
    const months = Map.groupBy(items, dateOf);
    return `<div class="year-group">
      <h3 id="${id}"><time datetime="${year}">${year}</time></h3>
      <div>${Array.from(months, ([month, rows]) => `<div class="month-group">
        <h4 id="${prefix}-${month}"${guide}>${monthLabel(month)}</h4>
        <ol aria-labelledby="${id} ${prefix}-${month}">${rows.map(renderItem).join('')}</ol>
      </div>`).join('\n')}</div>
    </div>`;
  }).join('\n');
}

// Modern arXiv identifiers start with the year and month of the original submission.
// Journal publication dates belong to the source line, not to this chronology.
function arxivMonth(paper) {
  const match = /^(\d{2})(0[1-9]|1[0-2])\.\d{4,5}$/.exec(paper.arxiv);
  if (!match) throw new Error(`Check first arXiv month for ${paper.slug}`);
  return `20${match[1]}-${match[2]}`;
}

function publicationList(papers, {esc, arxivLink, publicationSource}) {
  const articles = papers.filter(p => p.journal).length;
  const preprints = papers.length - articles;
  const stats = `${articles} journal article${articles === 1 ? '' : 's'} · ${preprints} preprint${preprints === 1 ? '' : 's'}`;
  const sorted = papers.toSorted((a,b) => b.arxiv.localeCompare(a.arxiv, 'en', {numeric:true}));
  function paperRow(p) {
    const year = p.date.slice(0,4);
    const source = p.journal
      ? `<a href="${esc(publicationSource(p))}"><cite>${esc(p.journal)}</cite> <time datetime="${year}">(${year})</time></a>`
      : arxivLink(p);
    return `<li><a class="pub-title" href="/publications/${esc(p.slug)}/">${esc(p.title)}</a><span class="pub-source">${source}</span></li>`;
  }
  return `<section id="publications" aria-labelledby="h-publications">
    <div class="pub-heading"><h2 id="h-publications">Publications</h2><p class="pub-stats">${stats}</p></div>
    <div class="pub-headings"><span id="time-guide">First on arXiv</span><span>Title &amp; source</span></div>
    ${byYearAndMonth(sorted, arxivMonth, 'pub', paperRow, 'time-guide')}
  </section>`;
}

export function renderCv(academic, papers, helpers) {
  const {esc, config} = helpers;
  const inline = text => esc(text)
    .replace(/\[([^\]]+)\]\(((?:https:\/\/|\/)[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replaceAll('\n', '<br>');

  const heading = (text, url) => url ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text);
  function talkRow({event, title, url, location}) {
    return `<li><h5>${heading(event, url)}</h5>
      <p class="org">${esc(title)}<span class="place">${esc(location)}</span></p></li>`;
  }

  function record({id, period, title, url, institution, details}) {
    return `<li class="record"${id ? ` id="${esc(id)}"` : ''}>
      <div class="when">${esc(period)}</div>
      <div class="record-body">
        <h3>${heading(title, url)}</h3>
        <p class="org">${inline(institution)}</p>
        ${details ? `<p class="description">${inline(details)}</p>` : ''}
      </div>
    </li>`;
  }

  const sections = [
    ['education', 'Education', academic.education],
    ['research-experience', 'Research experience', academic.experience],
    ['publications', 'Publications'],
    ['talks', 'Selected talks', academic.talks],
    ['service', 'Service & teaching', academic.service.map(item =>
      item.profile ? {...item, url:config[item.profile]} : item)]
  ];
  return `<div class="rail">
    <div class="cv-intro"><h1>Curriculum vitae</h1>
      <address id="contact" aria-label="Contact Mingyuan Wang">
        <a class="email" href="mailto:${esc(config.email)}">${esc(config.email)}</a>
        <div class="identity"><a rel="me" href="${esc(config.scholar)}">Google Scholar</a><a rel="me" href="${esc(config.orcid)}">ORCID</a></div>
      </address>
    </div>
    <nav aria-label="CV sections" class="index">${sections.map(([id,label]) =>
      `<a href="#${id}">${esc(label)}</a>`).join('')}</nav>
  </div>
  <div class="records">${sections.map(([id,label,entries]) => id === 'publications'
    ? publicationList(papers, helpers)
    : `<section id="${id}" aria-labelledby="h-${id}"><h2 id="h-${id}">${esc(label)}</h2>
       ${id === 'talks'
         ? byYearAndMonth(entries, item => item.date, 'talk', talkRow)
         : `<ol>${entries.map(record).join('\n')}</ol>`}
     </section>`).join('\n')}
  </div>`;
}
