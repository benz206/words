import "./preview.css"

export function ImposterPreview() {
  return <div className="preview imposter-preview" aria-hidden="true">
    <div><small>The word is</small><b>Pizza</b></div>
    <div><small>You’re the</small><b>Imposter</b><small>Hint: Sharing</small></div>
  </div>
}

export function ImposterRules() {
  return <>
    <p>One phone, 3 to 12 players. Add everyone’s names, then pass the phone to whoever is on the card.</p>
    <p>Tap to flip your card, read it, then tap to hide it. Everyone sees the same word except the imposter, who only gets a hint.</p>
    <p>Once everyone has looked, the game picks who gives the first clue. Take turns giving a one-word clue, then work out who’s bluffing.</p>
    <p>Choose <strong>Reveal imposter</strong> to see who it was, or <strong>Play again</strong> for a new word.</p>
  </>
}
