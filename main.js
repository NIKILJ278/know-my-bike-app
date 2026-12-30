{
  // Mileage calculator: the same full-tank-to-full-tank sum the app uses.
  const $ = (id) => document.getElementById(id);
  const num = (id) => parseFloat($(id).value.replace(/,/g, ''));
  const work = () => {
    const km = num('to') - num('from'), litres = num('litres'), price = num('price');
    const big = $('kmpl').querySelector('strong');
    if (!(km > 0) || !(litres > 0)) {
      big.textContent = '0.0';
      $('cost').textContent = km <= 0 ? 'The next reading has to be higher than the first.' : 'Fill in both readings and the litres.';
      return;
    }
    big.textContent = (km / litres).toFixed(1);
    $('cost').textContent = price > 0 ? `That's ₹${(litres * price / km).toFixed(2)} of petrol for every kilometre.` : '';
  };
  $('calc').addEventListener('input', work);
  $('calc').addEventListener('submit', (e) => e.preventDefault());
  work();

  // Feature screens: beside each text on a phone, one changing screen on a computer.
  const shots = {
    fuel: 'The fuel logbook, with litres, cost and km/l for each fill',
    garage2: 'This month\'s spending against a budget, and recent costs',
    vault: 'The vault, with insurance, PUC, RC and licence and when each expires',
    ask: 'Ask AI answering a question about tyre pressure with a pillion',
    speedo: 'The GPS speedometer at 54 km/h',
  };
  const picture = (name, alt) => {
    const img = new Image(780, 1688);
    img.loading = 'lazy';
    img.alt = alt;
    img.src = `img/${name}.webp`;
    return img;
  };
  const stage = $('stage'), steps = document.querySelectorAll('[data-shot]'), onStage = {};
  steps.forEach((step, i) => {
    const name = step.dataset.shot;
    const frame = document.createElement('div');
    frame.className = 'phone';
    frame.append(picture(name, shots[name]));
    step.append(frame);
    onStage[name] = picture(name, '');
    if (!i) onStage[name].className = 'on';
    stage.append(onStage[name]);
  });
  const watch = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) for (const n in onStage) onStage[n].classList.toggle('on', n === e.target.dataset.shot);
  }), { rootMargin: '-50% 0px -50% 0px' });
  steps.forEach((s) => watch.observe(s));

  const page = location.origin + location.pathname;
  $('share').href = 'https://wa.me/?text=' + encodeURIComponent(`Know My Bike keeps your bike's fuel, service, papers and group rides in one app. ${page}`);
}
