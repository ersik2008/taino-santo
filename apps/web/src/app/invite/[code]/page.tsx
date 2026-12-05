import { notFound } from "next/navigation";
import { Main } from "../../[[...screen]]/main";
import { screenFor } from "../../[[...screen]]/routes";

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  if (screenFor("/invite/" + (await params).code).kind !== "invite") notFound();
  return <Main/>;
}
