const interviewSection = document.querySelector('#interview')
const catalogue = [
  ['english','English','EN',499],
  ['hinglish','Hindi + English','HI / EN',599]
]
interviewSection.innerHTML = `
  <div class="fde-label">Interview prep &nbsp; / &nbsp; Digital products</div>
  <h2>Forward Deployed Engineer</h2>
  <div class="fde-grid">${catalogue.map(([sku,lang,label,price])=>`
    <article>
      <div class="fde-cover" aria-hidden="true">FDE<strong>100</strong>${label}</div>
      <div><h3>100 Interview Questions</h3>
      <p>Questions 1–100 · ${lang}<br>PDF · Private Google Drive access</p>
      <div class="purchase"><strong>₹${price}</strong><button type="button" data-sku="${sku}" disabled>Coming soon</button></div></div>
    </article>`).join('')}
  </div>
  <p class="store-note">After payment, open the Drive invitation with the Google account you enter at checkout. <a href="privacy.html">Privacy &amp; delivery</a></p>
  <dialog class="purchase-dialog" aria-labelledby="order-title">
    <form>
      <h3 id="order-title">Your order</h3>
      <p id="order-item"></p>
      <label>Google account email<input type="email" name="email" maxlength="254" autocomplete="email" required></label>
      <label>Phone with country code (optional)<input type="tel" name="phone" autocomplete="tel" placeholder="+91…" maxlength="20" pattern="\\+[1-9][0-9]{6,14}"></label>
      <label><input type="checkbox" required> I confirm this Google account is mine and agree to the use of these details for this order and support.</label>
      <p>Check your email carefully. Only this account will receive access. Prices are in INR.</p>
      <p role="alert"></p>
      <div class="purchase"><button type="button" class="cancel">Cancel</button><button type="submit">Pay via Razorpay ↗</button></div>
    </form>
  </dialog>`
const checkout = interviewSection.querySelector('dialog')
const form = checkout.querySelector('form')
const hosted = /^https?:$/.test(location.protocol)
const storePage = location.pathname.endsWith('products.html') ? 'store' : 'home'
function track(event) {
  if (hosted) fetch('/api/event',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({event,page:storePage}),keepalive:true}).catch(()=>{})
}
track('view')
document.addEventListener('click',e=>{
  const link=e.target.closest('a,button')
  if (!link) return
  if (link.matches('a[href^="products.html"],a[href="#library"],a[href="#interview"]')) track('library')
  if (link.matches('.card')) track('preview')
  if (link.matches('a[href^="https://wa.me/"]')) track('whatsapp')
})
let chosen
const errorBox=form.querySelector('[role=alert]')
if(hosted) fetch('/api/status').then(r=>r.json()).then(status=>{
  for(const button of interviewSection.querySelectorAll('[data-sku]')){
    const item=catalogue.find(row=>row[0]===button.dataset.sku)
    if(status.prices?.[item[0]]!==item[3])continue
    button.disabled=false
    button.textContent=status.test?'Test checkout':'Buy PDF ↗'
    button.onclick=()=>{
      chosen=item[0]
      track(chosen)
      errorBox.textContent=''
      form.querySelector('#order-item').textContent=(status.test?'TEST ONLY · No PDF delivery · ':'')+'FDE · 100 Questions · '+item[1]+' · ₹'+item[3]
      checkout.showModal()
    }
  }
}).catch(()=>{})
form.querySelector('.cancel').onclick=()=>checkout.close()
form.onsubmit=async e=>{
  e.preventDefault()
  const submit=form.querySelector('[type=submit]')
  if(submit.disabled)return
  submit.disabled=true
  errorBox.textContent='Preparing your payment link…'
  try {
    const response=await fetch('/api/order',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sku:chosen,email:form.elements.email.value.trim(),phone:form.elements.phone.value.trim(),consent:true})})
    const {url}=await response.json()
    if(!response.ok || !url)throw Error()
    location.assign(url)
  }catch{
    errorBox.textContent='Checkout unavailable. Check the details or contact Ajit before retrying.'
  }finally{submit.disabled=false}
}
