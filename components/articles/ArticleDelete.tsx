import { ActionFeedbackForm } from "@/components/ActionFeedbackForm";
import { ConfirmSubmitButton } from "@/components/ConfirmSubmitButton";
import { deleteArticle } from "@/lib/actions/article-actions";

export function ArticleDelete({ entry, fr }: {
  entry: { id: number; version: number; title: string }; fr: boolean;
}) {
  return <ActionFeedbackForm action={deleteArticle.bind(null, entry.id, entry.version)} className="essay-delete">
    <ConfirmSubmitButton className="secondary" message={fr
      ? `Supprimer définitivement « ${entry.title} » ? Son brouillon, son historique, les commentaires et les progressions seront supprimés. Les autres versions linguistiques seront conservées.`
      : `Permanently delete “${entry.title}”? Its draft, history, comments and reading progress will be deleted. Other language versions will be kept.`}>
      {fr ? "Supprimer l’exploration" : "Delete exploration"}
    </ConfirmSubmitButton>
  </ActionFeedbackForm>;
}
