import { ChangesetReview } from "./ChangesetReview";
import { languageService } from "./service";

export default function LspReviewHost() {
  return <ChangesetReview deps={languageService().changeset} />;
}
