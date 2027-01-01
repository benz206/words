import { Imposter } from "./imposter"
import "./imposter.css"

export const metadata = {
  title: "Imposter Who",
  description: "Pass one phone around. Everyone sees the secret word except the imposter, who only gets a hint.",
}

export default function ImposterPage() {
  return <Imposter/>
}
