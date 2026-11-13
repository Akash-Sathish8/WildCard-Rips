(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Nav: frosted once the page moves.
  const nav = document.getElementById('nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Vault: bolts round the frame, ticks round the dial.
  const bolts = document.getElementById('bolts');
  if (bolts) {
    for (let i = 0; i < 12; i++) {
      const b = document.createElement('span');
      b.className = 'bolt';
      b.style.transform = `rotate(${i * 30 + 15}deg) translateX(1010%)`;
      bolts.appendChild(b);
    }
  }
  const ticks = document.getElementById('ticks');
  if (ticks) {
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      const r1 = major ? 41 : 44, r2 = 48;
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', (Math.cos(a) * r1).toFixed(2));
      l.setAttribute('y1', (Math.sin(a) * r1).toFixed(2));
      l.setAttribute('x2', (Math.cos(a) * r2).toFixed(2));
      l.setAttribute('y2', (Math.sin(a) * r2).toFixed(2));
      l.setAttribute('stroke', major ? 'rgba(31,210,134,0.85)' : 'rgba(31,210,134,0.35)');
      l.setAttribute('stroke-width', major ? '1' : '0.6');
      ticks.appendChild(l);
    }
  }

  // Scroll reveals. The hero plays from CSS on load. In the phone swipe row the
  // three steps reveal together, since two of them start off to the side.
  const items = [...document.querySelectorAll('.reveal')].filter((el) => !el.closest('.hero'));
  const swipeRow = matchMedia('(max-width: 760px)');
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const group = e.target.classList.contains('step') && swipeRow.matches
          ? document.querySelectorAll('.step.reveal') : [e.target];
        group.forEach((el) => { el.classList.add('in'); io.unobserve(el); });
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((el) => io.observe(el));
  } else {
    items.forEach((el) => el.classList.add('in'));
  }

  // Nav pill: on phones it stays hidden while the hero form is on screen, so
  // there's never two "Join the waitlist" buttons at once (CSS gates it to <=860px).
  const heroField = document.querySelector('.hero .waitlist .field');
  if (heroField && 'IntersectionObserver' in window) {
    nav.classList.add('cta-gated');
    new IntersectionObserver(([e]) => nav.classList.toggle('cta', e.intersectionRatio < 0.6), {
      rootMargin: `-${nav.offsetHeight}px 0px 0px 0px`,
      threshold: [0, 0.6, 1],
    }).observe(heroField);
  }

  // How it works, phone swipe row: dots follow the scroll and jump on tap.
  const steps = document.querySelector('.steps');
  const dots = [...document.querySelectorAll('#stepDots button')];
  if (steps && dots.length) {
    const cards = [...steps.children];
    const nearest = () => {
      const mid = steps.scrollLeft + steps.clientWidth / 2;
      let best = 0;
      cards.forEach((c, i) => {
        const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
        if (d < Math.abs(cards[best].offsetLeft + cards[best].offsetWidth / 2 - mid)) best = i;
      });
      return best;
    };
    let frame = 0;
    const sync = () => {
      frame = 0;
      const i = nearest();
      dots.forEach((b, j) => (j === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    };
    steps.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(sync); }, { passive: true });
    dots.forEach((b, i) => b.addEventListener('click', () => {
      const c = cards[i];
      steps.scrollTo({ left: c.offsetLeft + c.offsetWidth / 2 - steps.clientWidth / 2, behavior: reduce ? 'auto' : 'smooth' });
    }));
  }

  // Packs: For Him / For Her.
  const packs = {
    him: {
      deuce: ['$15', 'Travel sprays and minis from the houses everyone knows.'],
      jack: ['$25', 'Everyday colognes and travel sprays, with a shot at niche.'],
      king: ['$100', 'Full-size designer bottles, with niche houses at the top.'],
      ace: ['$500', 'Niche and luxury houses, up to the rarest flacons.'],
    },
    her: {
      deuce: ['$15', 'Travel sprays and minis of the perfumes everyone knows.'],
      jack: ['$25', 'Everyday perfumes and travel sprays, with a shot at niche.'],
      king: ['$100', 'Full-size designer perfumes, with niche houses at the top.'],
      ace: ['$250', 'Niche and luxury houses, from Paris ateliers to New York.'],
    },
  };
  const shelf = document.getElementById('shelf');
  const cards = document.getElementById('cards');
  if (shelf && cards) {
    const thumb = shelf.querySelector('.thumb');
    const buttons = [...shelf.querySelectorAll('button')];
    const place = (btn) => {
      thumb.style.width = btn.offsetWidth + 'px';
      thumb.style.transform = `translateX(${btn.offsetLeft - 4}px)`;
    };
    const select = (btn) => {
      if (btn.getAttribute('aria-pressed') === 'true') return;
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      place(btn);
      const data = packs[btn.dataset.shelf];
      const apply = () => {
        cards.querySelectorAll('.card').forEach((c) => {
          const [price, desc] = data[c.dataset.pack];
          c.querySelector('.price').textContent = price;
          c.querySelector('.desc').textContent = desc;
        });
        cards.classList.remove('swap');
      };
      if (reduce) return apply();
      cards.classList.add('swap');
      setTimeout(apply, 220);
    };
    buttons.forEach((b) => b.addEventListener('click', () => select(b)));
    const init = () => place(buttons.find((b) => b.getAttribute('aria-pressed') === 'true'));
    if (document.fonts) document.fonts.ready.then(init); else init();
    addEventListener('resize', init);
  }

  // Cards: tilt toward the pointer, the sheen follows.
  if (!reduce && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.querySelectorAll('.card').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `rotateY(${x * 14}deg) rotateX(${-y * 14}deg) translateZ(0)`;
        card.style.setProperty('--sheen', `${115 + x * 60}deg`);
      });
      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
        card.style.removeProperty('--sheen');
      });
    });
  }

  // Film: play only while on screen; never autoplay under Reduce Motion.
  const film = document.getElementById('film');
  const toggle = document.getElementById('filmToggle');
  if (film && toggle) {
    let userPaused = reduce;
    const sync = () => {
      const paused = film.paused;
      toggle.querySelector('.i-pause').hidden = paused;
      toggle.querySelector('.i-play').hidden = !paused;
      toggle.setAttribute('aria-label', paused ? 'Play video' : 'Pause video');
    };
    film.addEventListener('play', sync);
    film.addEventListener('pause', sync);
    toggle.addEventListener('click', () => {
      if (film.paused) { userPaused = false; film.play().catch(() => {}); }
      else { userPaused = true; film.pause(); }
    });
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !userPaused) film.play().catch(() => {});
      else if (!e.isIntersecting) film.pause();
    }, { threshold: 0.4 }).observe(film);
    sync();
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
        form.classList.add('done');
        note.textContent = "We'll email you when WildCard opens.";
      } catch (err) {
        note.textContent = err instanceof TypeError ? 'You look offline. Try again.' : err.message;
        note.classList.add('error');
      } finally {
        button.disabled = false;
      }
    });
  });
})();
