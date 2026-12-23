import { notFound } from "next/navigation";

/** Unknown paths below a language end in that language's not-found page. */
export default function Rest() {
  notFound();
}
