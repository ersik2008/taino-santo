import { notFound } from "next/navigation";
import { Main } from "../../[[...screen]]/main";
import { screenFor } from "../../[[...screen]]/routes";

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  if (screenFor("/groups/" + (await params).id).kind !== "group") notFound();
  return <Main/>;
}
