const interviewSection = document.querySelector('#interview')
interviewSection.innerHTML = `
  <div class="fde-label">Interview prep &nbsp; / &nbsp; English PDFs</div>
  <h2>Forward Deployed Engineer</h2>
  <div class="fde-grid">
    <article>
      <div class="fde-cover" aria-hidden="true">FDE<strong>Aa</strong>ENGLISH</div>
      <div><h3>Interview Preparation in English</h3>
      <p>Prepare to explain your projects and technical decisions in English.</p>
      <span data-file="englishGuide">PDF coming soon</span></div>
    </article>
    <article>
      <div class="fde-cover" aria-hidden="true">FDE<strong>100</strong>QUESTIONS</div>
      <div><h3>100 Interview Questions</h3>
      <p>Practise questions 1–100 in English, one mock interview at a time.</p>
      <span data-file="questions1to100">PDF coming soon</span></div>
    </article>
  </div>`
for (const slot of interviewSection.querySelectorAll('[data-file]')) {
  const value = window.fdeLinks?.[slot.dataset.file]?.trim()
  if (!value) continue
  try {
    const url = new URL(value)
    const file = /^\/file\/d\/[\w-]+(\/|$)/.test(url.pathname)
      || (url.pathname === '/open' && /^[\w-]+$/.test(url.searchParams.get('id') || ''))
    if (url.origin !== 'https://drive.google.com' || !file || url.username || url.password) throw Error()
    const link = document.createElement('a')
    link.href = url.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = 'Open PDF on Drive ↗'
    link.setAttribute('aria-label', link.textContent + ' — ' + slot.parentElement.querySelector('h3').textContent)
    slot.replaceWith(link)
  } catch {
    console.warn('Check the Google Drive file link for ' + slot.dataset.file)
  }
}
