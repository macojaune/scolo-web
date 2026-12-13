export const reelDuration = 7.5

// Runs in an offline canvas. The three beats share a layout with the 4:5 post.
export function drawFrame({ kind, time, data, duration }) {
  const film = kind === 'reel'
  const tall = kind !== 'post'
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = tall ? 1920 : 1350
  const c = canvas.getContext('2d')
  const result = data.payout > 0
  const beat = duration / 3
  const gold = '#facc15', white = '#fff', black = '#090908'
  c.fillStyle = '#000'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.translate(0, tall ? 208 : 0)
  function label(value, x, y, size, color, weight = 700, width = 905, spacing = -.033) {
    c.font = `${weight} ${size}px Geist`
    c.letterSpacing = `${size * spacing}px`
    c.fillStyle = color
    c.fillText(value, x, y, width)
  }
  function line(x, y, a, b, color, width) {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(a, b)
    c.stroke()
  }
  label('BÈT', 76, 136, 80, gold, 900)
  label('a milpat', 235, 136, 35, gold)
  c.textAlign = 'right'
  label('GUADELOUPE', 985, 130, 24, white, 700, 400, .1)
  c.textAlign = 'left'
  line(80, 182, 993, 182, '#43413b', 2)
  if (film) line(80, 182, 80 + 913 * time / duration, 182, gold, 5)

  function smooth(x) {
    const u = Math.max(0, Math.min(1, x))
    return u * u * (3 - 2 * u)
  }

  // Neighbouring scenes share a single curve, including during the handoff.
  // A positive displacement is incoming, a negative one is outgoing.
  function offset(scene, delay, span) {
    if (!film) return 0
    const cross = boundary => smooth(.5 + (time - boundary * beat - delay) / span)
    const incoming = scene === 0 ? 0 : 1 - cross(scene)
    const outgoing = scene === 2 ? 0 : cross(scene + 1)
    return incoming - outgoing
  }

  function ticket(scene) {
    const shift = offset(scene, .015, .78)
    if (Math.abs(shift) === 1) return
    const age = time - scene * beat
    const intro = film && scene === 0 ? (1 - smooth(time / .46)) : 0
    const reveal = film && scene ? 1 - smooth((age + .17) / .38) : 0
    const settle = film ? Math.sin(Math.max(0, age) * 11) * Math.exp(-Math.max(0, age) * 3.8) : 0
    const tilt = film ? [-.07, .065, -.06][scene] + .013 * Math.sin(time * 3) : -.07
    const scale = film ? 1 + .09 * settle + .035 * smooth(age / beat) - .12 * shift ** 2 - .15 * intro : 1
    c.save()
    c.translate(531 + shift * 1130, 813 + 145 * shift ** 2 + 95 * intro - 27 * settle)
    c.rotate(tilt + shift * .34 + intro * .18)
    c.scale(scale, scale)
    c.fillStyle = gold
    c.beginPath()
    c.roundRect(-430, -195, 860, 390, 24)
    c.fill()
    for (const x of [-430, 430]) {
      c.beginPath()
      c.arc(x, 58, 24, 0, Math.PI * 2)
      c.fillStyle = '#000'
      c.fill()
    }
    c.setLineDash([12, 12])
    line(-389, 58, 389, 58, '#715000', 3)
    c.setLineDash([])
    c.textAlign = 'center'
    const heading = ['DERNIÈRE APPARITION', data.tickets.toUpperCase(), 'CAGNOTTE DE DÉPART'][scene]
    const number = [data.time, result ? `${data.payout} Zikak` : 'Manche finie', `${data.startingPot} Zikak`][scene]
    const foot = [data.date, film ? (result ? data.stakes : 'On remet ça ?') : `${data.date}  ·  ${data.time}`, 'Choisis ta date pour jouer.'][scene]
    label(heading, 0, -121, 31, black, 700, 715, .09)
    // Reveal the actual value without flashing invented intermediate scores.
    c.save()
    c.beginPath()
    c.rect(-385, -115, 770, 166)
    c.clip()
    label(number, 0, 19 + 150 * reveal, 148, black, 900, 750, -.018)
    c.restore()
    label(foot, 0, 145, 46, black, 700, 760)
    c.restore()
  }

  const footer = tall ? 1260 : 1145
  function lettering(scene) {
    const title = film
      ? [['Devine qui', 'est revenu.'], ['Fin de', 'manche.'], ['Le prochain,', 'c’est quand ?']][scene]
      : ['Le scolo', 'est revenu.']
    // Stagger the two lines and fade each one out before its successor arrives.
    for (let row = 0; row < 2; row++) {
      const shift = offset(scene, -.105 + .11 * row, .64)
      const opacity = 1 - smooth(Math.abs(shift) * 2)
      if (!opacity) continue
      c.save()
      c.globalAlpha = opacity
      label(title[row], 70 + 190 * shift, 355 + row * 140 + 34 * shift, 148, row ? gold : white, 900)
      c.restore()
    }
    const visible = 1 - smooth(Math.abs(offset(scene, -.09, .64)) * 2.6)
    // Glints around the winning ticket leave space below for a manual tag.
    if (scene === 1 && result && visible) {
      for (const [x, y, r] of [[884, 355, 47], [948, 296, 20], [906, 443, 13]]) {
        const size = r * (film ? (1 + .24 * Math.sin(time * 6 + r)) * visible : 1)
        c.save()
        c.translate(x, y)
        c.rotate(.18 + (film ? (1 - visible) * 1.3 : 0))
        c.beginPath()
        c.moveTo(size, 0)
        for (let i = 0; i < 4; i++) {
          c.quadraticCurveTo(size * .12, size * .12, 0, size)
          c.rotate(Math.PI / 2)
        }
        c.fillStyle = r === 47 ? gold : white
        c.fill()
        c.restore()
      }
    }

    const shift = offset(scene, .1, .49)
    if (Math.abs(shift) === 1) return
    const prompt = film
      ? ['Encore un scolo chez moi.', 'La prochaine manche est ouverte.', 'À toi de jouer !'][scene]
      : `Nouvelle manche   ·   ${data.startingPot} Zikak au départ`
    c.save()
    c.textAlign = 'center'
    c.globalAlpha = Math.max(0, 1 - Math.abs(shift) * 2)
    label(prompt, 530, footer + 42 * shift, 43, white, 700, 895)
    c.restore()
  }

  for (const scene of film ? [0, 1, 2] : [1]) {
    lettering(scene)
    ticket(scene)
  }
  c.textAlign = 'center'
  label('scolo.marvinl.com', 530, footer + 85, 68, gold, 900)
  label('Points de jeu gratuits  ·  Sans argent réel', 530, footer + 141, 27, '#bcbcbc', 500, 880, 0)
  return canvas.toDataURL('image/png').split(',')[1]
}
