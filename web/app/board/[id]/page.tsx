import { BoardView } from "../../../components/BoardView";

export default async function BoardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const safeId = id.slice(0, 64).replace(/[^a-zA-Z0-9_-]/g, "");
  return <BoardView boardId={safeId || "demo"} />;
}
