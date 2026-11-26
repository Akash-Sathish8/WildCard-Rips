(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const io = 'IntersectionObserver' in window;

  // Launch switch: <html data-phase="live"> turns every waitlist CTA into a link to the app and
  // swaps each waitlist form for an "Enter the vault" button. "waitlist" leaves the page as written.
  // Runs first so the reveal, join and dock code below see the swapped markup.
  const applyPhase = () => {
    if (document.documentElement.dataset.phase !== 'live') return;
    // Straight to the packs: anyone can look around; an account is asked for at Rip.
    const app = 'https://app.ripwildcard.com/packs';
    document.querySelectorAll('a[href$="#join"]').forEach((a) => {
      a.href = app;
      a.removeAttribute('data-join');
      if (!a.closest('.pack')) a.textContent = 'Enter the vault'; // pack buttons keep "Rip Deuce" etc.
    });
    // Same id, class and delay as the form, so layout, reveal and the dock keep working.
    document.querySelectorAll('form.waitlist').forEach((form) => {
      const box = document.createElement('div');
      box.id = form.id;
      box.className = form.className;
      box.style.cssText = form.style.cssText;
      box.append(Object.assign(document.createElement('a'), { className: 'btn', href: app, textContent: 'Enter the vault' }));
      form.replaceWith(box);
    });
    document.querySelectorAll('[data-live]').forEach((el) => { el.textContent = el.dataset.live; });
  };
  applyPhase();

  // Nav: frosted once the page moves (the legal pages ship it frosted).
  const nav = document.getElementById('nav');
  if (nav) {
    const onScroll = () => nav.classList.toggle('scrolled', scrollY > 8);
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // Scroll reveals. The hero plays from CSS on load. In the phone swipe row every pack reveals
  // together, since the ones off to the side never intersect.
  const items = [...document.querySelectorAll('.reveal')].filter((el) => !el.closest('.hero'));
  if (io && !reduce) {
    const swipeRow = matchMedia('(max-width: 699px)');
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const group = e.target.classList.contains('pack') && swipeRow.matches
          ? document.querySelectorAll('.pack.reveal') : [e.target];
        group.forEach((el) => { el.classList.add('in'); obs.unobserve(el); });
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((el) => obs.observe(el));
  } else {
    items.forEach((el) => el.classList.add('in'));
  }

  // Ticker: a second copy makes the loop seamless (only when it moves).
  const tick = document.getElementById('tick');
  if (tick && !reduce) {
    [...tick.children].forEach((c) => { const k = c.cloneNode(true); k.setAttribute('aria-hidden', 'true'); tick.appendChild(k); });
  }

  // Packs: For Him / For Her. Each card's Rip button opens that pack in the app (For Her's are her-*).
  const SLUGS = { deuce: 'minis', jack: 'daily-wear', king: 'designer-edit', ace: 'niche-reserve' };
  const packs = {
    him: {
      deuce: ['$15', 'Travel sprays and minis from the houses everyone knows.', 'Nishane Wulong Cha Extrait 15 ml', '$91'],
      jack: ['$25', 'Everyday colognes and travel sprays, with a shot at niche.', 'Tom Ford Eau de Soleil Blanc 100 ml', '$244'],
      king: ['$100', 'Full-size designer bottles, with niche houses at the top.', 'Roja Haute Luxe 100 ml', '$900'],
      ace: ['$500', 'Niche and luxury houses, up to a 2010 Aventus flacon.', 'Creed Aventus 2010, 250 ml', '$2,800'],
    },
    her: {
      deuce: ['$15', 'Travel sprays and minis of the perfumes everyone knows.', 'Nishane Wulong Cha Extrait 15 ml', '$91'],
      jack: ['$25', 'Everyday perfumes and travel sprays, with a shot at niche.', "Dior J'adore EDP 100 ml", '$260'],
      king: ['$100', 'Full-size designer perfumes, with niche houses at the top.', 'Bond No. 9 New York Nights 100 ml', '$680'],
      ace: ['$250', 'Niche and luxury houses, from Kurkdjian to Bond No. 9.', 'Kurkdjian Baccarat Rouge 540 Extrait 75 ml', '$869'],
    },
  };
  const seg = document.getElementById('seg');
  const row = document.getElementById('packs-row');
  if (seg && row) {
    const buttons = [...seg.querySelectorAll('button')];
    const select = (btn) => {
      if (btn.getAttribute('aria-pressed') === 'true') return;
      const shelf = btn.dataset.shelf;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      seg.dataset.active = shelf;
      const apply = () => {
        row.querySelectorAll('.pack').forEach((card) => {
          const [price, desc, top, val] = packs[shelf][card.dataset.pack];
          card.querySelector('.price').textContent = price;
          card.querySelector('.desc').textContent = desc;
          card.querySelector('.tb').textContent = top;
          card.querySelector('.val').textContent = `${val} value`;
          const rip = card.querySelector('a.btn');
          if (rip) rip.href = `https://app.ripwildcard.com/packs/${shelf === 'her' ? 'her-' : ''}${SLUGS[card.dataset.pack]}`;
        });
        row.classList.remove('swap');
      };
      if (reduce) return apply();
      row.classList.add('swap');
      setTimeout(apply, 180);
    };
    buttons.forEach((b) => b.addEventListener('click', () => select(b)));
  }

  // Phone swipe row: dots follow the scroll and jump on tap.
  const dots = [...document.querySelectorAll('#packDots button')];
  if (row && dots.length) {
    const cards = [...row.children];
    let frame = 0;
    const sync = () => {
      frame = 0;
      const max = row.scrollWidth - row.clientWidth;
      // Snap is at the start edge, so the last card can't reach it: the end of the scroll means the last card.
      let i = 0;
      if (max > 0 && row.scrollLeft >= max - 4) i = cards.length - 1;
      else cards.forEach((c, j) => { if (c.offsetLeft - row.offsetLeft - 20 <= row.scrollLeft) i = j; });
      dots.forEach((b, j) => (j === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    };
    row.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(sync); }, { passive: true });
    dots.forEach((b, i) => b.addEventListener('click', () => {
      row.scrollTo({ left: cards[i].offsetLeft - cards[0].offsetLeft, behavior: reduce ? 'auto' : 'smooth' });
    }));
  }

  // Desktop only: the hero card and the pack cards lean toward the pointer.
  if (!reduce && finePointer) {
    const hero = document.querySelector('.hero');
    const card = document.getElementById('heroCard');
    if (hero && card) {
      hero.addEventListener('pointermove', (e) => {
        const r = hero.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `translate(-50%, -50%) rotateY(${x * 18}deg) rotateX(${-y * 12}deg)`;
      });
      hero.addEventListener('pointerleave', () => { card.style.transform = ''; });
    }
    document.querySelectorAll('.pack').forEach((p) => {
      const foil = p.querySelector('.foil');
      p.addEventListener('pointermove', (e) => {
        const r = p.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        p.style.transform = `translateY(-4px) rotateY(${x * 10}deg) rotateX(${-y * 8}deg)`;
        foil.style.setProperty('--sheen', `${115 + x * 70}deg`);
      });
      p.addEventListener('pointerleave', () => { p.style.transform = ''; foil.style.removeProperty('--sheen'); });
    });
  }

  // "Rip …" and the join bar take you to the closing form, ready to type.
  const closeForm = document.getElementById('closeForm');
  document.querySelectorAll('[data-join]').forEach((a) => a.addEventListener('click', (e) => {
    if (!closeForm) return;
    e.preventDefault();
    closeForm.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    const input = closeForm.querySelector('input[type=email]');
    if (input && !closeForm.classList.contains('done')) setTimeout(() => input.focus({ preventScroll: true }), reduce ? 0 : 450);
  }));

  // Phones: the join bar shows once the hero form has scrolled away, and hides at the closing form.
  const dock = document.getElementById('dock');
  const heroForm = document.getElementById('heroForm');
  if (dock && heroForm && closeForm && io) {
    const seen = new Map();
    const update = () => {
      const heroGone = seen.get(heroForm) === false;
      const closeShown = seen.get(closeForm) === true;
      const joined = heroForm.classList.contains('done') || closeForm.classList.contains('done');
      dock.classList.toggle('show', heroGone && !closeShown && !joined);
    };
    new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target, e.isIntersecting));
      update();
    }, { threshold: 0 }).observe(heroForm);
    const closeObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target, e.isIntersecting));
      update();
    }, { rootMargin: '0px 0px -10% 0px' });
    closeObs.observe(closeForm);
    dock.update = update;
  }

  // Waitlist.
  document.querySelectorAll('form.waitlist').forEach((form) => {
    const note = form.querySelector('.note');
    const button = form.querySelector('button');
    const input = form.querySelector('input[type=email]');
    const original = note.textContent;
    input.addEventListener('input', () => {
      if (note.classList.contains('error')) { note.classList.remove('error'); note.textContent = original; }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        note.textContent = 'Enter a valid email.';
        note.classList.add('error');
        input.focus();
        return;
      }
      button.disabled = true;
      try {
        const res = await fetch('/api/waitlist', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, company: form.querySelector('.hp').value }),
        });
        if (res.status === 429) throw new Error('Too many tries. Give it a few minutes.');
        if (!res.ok) throw new Error('Something went wrong. Try again.');
        // Both forms flip, so the page never asks twice.
        document.querySelectorAll('form.waitlist').forEach((f) => f.classList.add('done'));
        if (dock && dock.update) dock.update();
      } catch (err) {
        note.textContent = err instanceof TypeError ? 'You look offline. Try again.' : err.message;
        note.classList.add('error');
      } finally {
        button.disabled = false;
      }
    });
  });
})();
