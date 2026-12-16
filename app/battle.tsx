import { botLevels, botNames, ruleNames, rulesets, type BotLevel, type Rules } from "./game"

type Battle = { level: BotLevel; rules: Rules }

function Choices<Key extends string>({ legend, name, keys, options, value, choose, busy }: {
  legend: string
  name: string
  keys: Key[]
  options: Record<Key, { name: string; summary: string }>
  value: Key
  choose: (key: Key) => void
  busy: boolean
}) {
  return <fieldset className={`choices ${name}`} disabled={busy}>
    <legend>{legend}</legend>
    {keys.map(key => <label key={key}>
      <input type="radio" name={name} value={key} checked={value === key} onChange={() => choose(key)}/>
      <strong>{options[key].name}</strong>
      <small>{options[key].summary}</small>
    </label>)}
  </fieldset>
}

export function BattleOptions({ value, choose, busy }: { value: Battle; choose: (battle: Battle) => void; busy: boolean }) {
  return <>
    <Choices legend="Opponent" name="level" keys={botNames} options={botLevels} value={value.level} busy={busy}
      choose={level => choose({ ...value, level })}/>
    <Choices legend="Rules" name="rules" keys={ruleNames} options={rulesets} value={value.rules} busy={busy}
      choose={rules => choose({ ...value, rules })}/>
  </>
}
