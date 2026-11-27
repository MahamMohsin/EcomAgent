const auth=await fetch('/api/auth/me').then(r=>r.json());
if(auth.seller){
  document.body.classList.remove('signed-out');
  await import('/app.js');
}else{
  document.body.classList.add('signed-out');
  const section=document.createElement('section');section.className='auth-shell';
  section.innerHTML=`<p class="eyebrow">ECOMAGENT · SELLER OPERATIONS</p><h1>${auth.configured?'Welcome back.':'Set up your workspace.'}</h1><p class="muted">${auth.configured?'Sign in to manage orders, fulfillment, and alerts.':'Create the seller password for this local workspace. Customers use the separate storefront.'}</p><form id="seller-login"><label for="seller-password">${auth.configured?'Seller password':'Choose a seller password'}</label><input id="seller-password" type="password" autocomplete="${auth.configured?'current-password':'new-password'}" minlength="${auth.configured?1:12}" maxlength="200" required><button class="primary">${auth.configured?'Sign in':'Create seller workspace'}</button></form><p id="auth-error" role="alert"></p><p class="fineprint">${auth.configured?'':'Use at least 12 characters. Initial setup is allowed only from this computer. '}<a href="/shop">Visit customer storefront ↗</a></p>`;
  document.body.append(section);
  section.querySelector('form').onsubmit=async event=>{
    event.preventDefault();const button=section.querySelector('button');button.disabled=true;
    try{
      const response=await fetch(auth.configured?'/api/auth/login':'/api/auth/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:section.querySelector('input').value})});
      const data=await response.json();if(!response.ok)throw Error(data.error);
      location.reload();
    }catch(error){section.querySelector('#auth-error').textContent=error.message;}
    finally{button.disabled=false;}
  };
}
