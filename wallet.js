(() => {
  const $ = (s, r=document) => r.querySelector(s);
  const modal = $('#walletModal');
  const openButtons = document.querySelectorAll('[data-connect-wallet]');
  const statusEl = $('#walletStatus');
  const listEl = $('#walletList');
  const manualWrap = $('#manualWallet');
  const manualInput = $('#manualAddress');
  let connected = null;
  try { connected = JSON.parse(localStorage.getItem('wowo-wallet') || 'null'); } catch {}

  const short = a => a && a.length > 18 ? `${a.slice(0,8)}…${a.slice(-6)}` : a;
  const isBtc = a => /^(bc1[ac-hj-np-z02-9]{11,71}|[13][a-km-zA-HJ-NP-Z1-9]{25,39})$/.test((a||'').trim());
  function renderButton() {
    openButtons.forEach(b => {
      b.textContent = connected?.address ? `● ${short(connected.address)}` : 'Connect Wallet';
      b.title = connected?.address ? `${connected.name}: ${connected.address}` : 'Connect a Bitcoin / RGB wallet';
    });
  }
  function save(name, address, network='Bitcoin Mainnet') {
    connected = {name, address, network};
    localStorage.setItem('wowo-wallet', JSON.stringify(connected));
    renderButton(); renderList();
    statusEl.innerHTML = `<b>Connected with ${name}</b><br><span>${address}</span><br><small>${network} · Read-only connection. WOWO never asks for your seed phrase.</small>`;
  }
  function fail(message) { statusEl.innerHTML = `<b>Connection not completed</b><br><span>${message}</span>`; }
  function busy(name) { statusEl.innerHTML = `<b>Opening ${name}…</b><br><span>Approve the connection inside your wallet. No payment or signature is requested.</span>`; }

  function bitmaskCall(call, timeoutMs=30000) {
    return new Promise((resolve,reject) => {
      const id = `WOWO_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
      const timer = setTimeout(() => { cleanup(); reject(new Error('BitMask did not respond. Install or unlock BitMask, then try again.')); }, timeoutMs);
      function cleanup(){ clearTimeout(timer); removeEventListener('message', onMessage); }
      function onMessage(e){ if(e.source===window && e.data?.returnid===id){ cleanup(); resolve(e.data); } }
      addEventListener('message', onMessage);
      postMessage({call,id,dateId:id}, '*');
    });
  }

  const wallets = [
    {
      id:'darkhorse', name:'DarkHorse Wallet', badge:'RGB', desc:'RGB assets on Bitcoin',
      detected:() => Boolean(window.darkhorse || window.darkHorseWallet || window.dhorse || window.DarkHorseWallet),
      connect: async () => {
        const p = window.darkhorse || window.darkHorseWallet || window.dhorse || window.DarkHorseWallet;
        if (!p) throw new Error('DarkHorse is not injected on this domain yet. Open DarkHorse → Site Management, enable wowocoin.cc.cd, refresh this page, then connect. If your version only allows approved partner sites, use BitMask, WebRGB, or watch-only mode below.');
        let result;
        if (p.requestAccounts) result = await p.requestAccounts();
        else if (p.connect) result = await p.connect();
        else if (p.enable) result = await p.enable();
        else if (p.request) result = await p.request({method:'requestAccounts'});
        const address = Array.isArray(result) ? result[0] : result?.address || result?.accounts?.[0] || await p.getAddress?.();
        if (!address) throw new Error('DarkHorse connected without returning a Bitcoin address.');
        return {address};
      }
    },
    {
      id:'bitmask', name:'BitMask', badge:'RGB', desc:'Bitcoin, Lightning & RGB',
      detected:() => true,
      connect: async () => {
        const vault = await bitmaskCall('get_vault');
        if (vault?.errorTitle || vault?.errorMessage) throw new Error(vault.errorMessage || vault.errorTitle);
        const result = await bitmaskCall('get_address');
        const address = result?.address || result?.btcAddress || result?.account;
        if (!address) throw new Error('BitMask authorized the site but did not return an address. Unlock BitMask and try again.');
        return {address, network: result?.network || 'Bitcoin Mainnet'};
      }
    },
    {
      id:'webrgb', name:'WebRGB Wallet', badge:'RGB', desc:'KaleidoSwap / WebRGB compatible',
      detected:() => Boolean(window.rgb),
      connect: async () => {
        if (!window.rgb) throw new Error('No WebRGB wallet was detected in this browser.');
        await window.rgb.enable?.();
        const info = await window.rgb.getInfo?.().catch(()=>null);
        const address = await window.rgb.getAddress?.();
        if (!address) throw new Error('The WebRGB wallet did not return a Bitcoin address.');
        return {address, network: info?.network || 'Bitcoin Mainnet'};
      }
    },
    {
      id:'unisat', name:'UniSat', badge:'BTC', desc:'Bitcoin Taproot wallet',
      detected:() => Boolean(window.unisat),
      connect: async () => {
        if (!window.unisat) throw new Error('UniSat was not detected in this browser.');
        const accounts = await window.unisat.requestAccounts();
        const network = await window.unisat.getNetwork?.().catch(()=>null);
        if (!accounts?.[0]) throw new Error('UniSat did not return an account.');
        return {address:accounts[0], network: network === 'livenet' ? 'Bitcoin Mainnet' : network || 'Bitcoin'};
      }
    },
    {
      id:'xverse', name:'Xverse', badge:'BTC', desc:'Bitcoin wallet',
      detected:() => Boolean(window.XverseProviders?.BitcoinProvider || window.BitcoinProvider),
      connect: async () => {
        const p = window.XverseProviders?.BitcoinProvider || window.BitcoinProvider;
        if (!p?.request) throw new Error('Xverse was not detected in this browser.');
        const result = await p.request('getAccounts', {purposes:['payment','ordinals'], message:'Connect to WOWO'});
        const accounts = result?.result?.addresses || result?.addresses || result?.result || [];
        const account = accounts.find(a => a.purpose === 'payment') || accounts[0];
        const address = account?.address || account;
        if (!address) throw new Error('Xverse did not return a Bitcoin address.');
        return {address};
      }
    },
    {
      id:'leather', name:'Leather', badge:'BTC', desc:'Bitcoin wallet',
      detected:() => Boolean(window.LeatherProvider),
      connect: async () => {
        if (!window.LeatherProvider?.request) throw new Error('Leather was not detected in this browser.');
        const result = await window.LeatherProvider.request('getAddresses');
        const addresses = result?.result?.addresses || result?.addresses || [];
        const account = addresses.find(a => a.type === 'p2tr') || addresses.find(a => String(a.address||'').startsWith('bc1')) || addresses[0];
        if (!account?.address) throw new Error('Leather did not return a Bitcoin address.');
        return {address:account.address};
      }
    }
  ];

  function renderList() {
    listEl.innerHTML = '';
    wallets.forEach(w => {
      const detected = w.detected();
      const button = document.createElement('button');
      button.className = 'wallet-option'; button.type = 'button';
      button.innerHTML = `<span class="wallet-icon">${w.name.slice(0,1)}</span><span class="wallet-meta"><b>${w.name}</b><small>${w.desc}</small></span><span class="wallet-badge">${detected ? 'Detected' : w.badge}</span>`;
      button.onclick = async () => {
        busy(w.name);
        try { const r = await w.connect(); save(w.name, r.address, r.network); }
        catch(e){ fail(e?.message || 'The wallet rejected the connection.'); }
      };
      listEl.appendChild(button);
    });
    if (connected?.address) {
      const disconnect = document.createElement('button');
      disconnect.className = 'wallet-disconnect'; disconnect.type='button'; disconnect.textContent='Disconnect Wallet';
      disconnect.onclick = () => { connected=null; localStorage.removeItem('wowo-wallet'); renderButton(); renderList(); statusEl.innerHTML='<b>Wallet disconnected</b><br><span>Choose a Bitcoin or RGB wallet to connect.</span>'; };
      listEl.appendChild(disconnect);
    }
  }

  function open(){ modal.classList.add('open'); document.body.style.overflow='hidden'; renderList(); if(connected?.address) save(connected.name, connected.address, connected.network); }
  function close(){ modal.classList.remove('open'); document.body.style.overflow=''; }
  openButtons.forEach(b => b.addEventListener('click', open));
  $('#walletClose').addEventListener('click', close);
  modal.addEventListener('click', e => { if(e.target===modal) close(); });
  addEventListener('keydown', e => { if(e.key==='Escape') close(); });
  $('#manualToggle').addEventListener('click', () => manualWrap.classList.toggle('open'));
  $('#manualConnect').addEventListener('click', () => {
    const address = manualInput.value.trim();
    if(!isBtc(address)) return fail('Enter a valid Bitcoin mainnet address beginning with bc1, 1, or 3.');
    save('Watch-Only Wallet', address, 'Bitcoin Mainnet · Watch-only');
  });
  renderButton();
})();
