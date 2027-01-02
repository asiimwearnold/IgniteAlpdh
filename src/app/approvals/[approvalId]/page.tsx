import ApprovalDetail from "@/app/approvals/approval-detail";

export default async function ApprovalPage({ params }: { params: Promise<{ approvalId: string }> }) {
  const { approvalId } = await params;
  return <ApprovalDetail approvalId={approvalId} />;
}
