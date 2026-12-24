import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilValue } from "recoil";
import { Post } from "../../models/index";
import { IconPlus, IconTrash, IconPencil, IconCheck, IconX } from "@tabler/icons-react";
import { shiftState } from "../../stores/shiftStore";
import { RequirementChips } from "../qualifications/RequirementChip";
import { RequirementsEditor } from "../qualifications/RequirementsEditor";
import { BottomSheet } from "./BottomSheet";

// The activity range and the shift intensity live on the roster screen (ShiftTimesCard): they shape
// the roster, so changing them shows the effect at once. This tab is just the posts list.
interface SettingsTabProps {
  posts: Post[];
  onAddPost: () => void;
  onRemovePost: (postId: string) => void;
  onEditPost: (postId: string, newName: string) => void;
  editingPostId: string | null;
  setEditingPostId: (id: string | null) => void;
  editingPostName: string;
  setEditingPostName: (name: string) => void;
  savePostEdit: () => void;
}

export function SettingsTab({
  posts,
  onAddPost,
  onRemovePost,
  editingPostId,
  setEditingPostId,
  editingPostName,
  setEditingPostName,
  savePostEdit,
}: SettingsTabProps) {
  const { t } = useTranslation();
  const [deleteConfirmPostId, setDeleteConfirmPostId] = useState<string | null>(null);
  const { activeRosterId } = useRecoilValue(shiftState);
  const [requirementsPostId, setRequirementsPostId] = useState<string | null>(null);
  // undefined also when the post was deleted meanwhile (sync): the sheet goes with it
  const requirementsPost = posts.find((p) => p.id === requirementsPostId);
  const closeRequirements = () => setRequirementsPostId(null);

  return (
    <>
    <div className="px-4 py-4 pb-24 space-y-5">
      {/* Posts */}
      <div className="rounded-lg border border-border p-4 space-y-3">
        <h2 className="text-sm font-semibold">{t("posts")}</h2>
        {posts.length === 0 ? (
          <div className="text-center py-4 text-muted-foreground">
            <p className="text-sm">{t("noPostsYet")}</p>
            <p className="text-xs mt-1">{t("tapToAddFirstPost")}</p>
          </div>
        ) : (
        <div className="divide-y divide-border">
          {posts.map((post) => (
            <div key={post.id} className="flex items-center gap-2 min-h-[64px] py-2">
              {editingPostId === post.id ? (
                <>
                  <input
                    type="text"
                    value={editingPostName}
                    onChange={(e) => setEditingPostName(e.target.value)}
                    className="flex-1 px-3 py-2 border border-border rounded-md text-sm bg-background text-foreground"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") savePostEdit();
                      if (e.key === "Escape") setEditingPostId(null);
                    }}
                  />
                  <button
                    onClick={savePostEdit}
                    aria-label={t("saveName")}
                    className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <IconCheck size={18} className="text-primary" />
                  </button>
                  <button
                    onClick={() => setEditingPostId(null)}
                    aria-label={t("cancel")}
                    className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <IconX size={18} />
                  </button>
                </>
              ) : (
                <>
                  {/* The name and its requirements are one tap target; the pencil renames */}
                  <button
                    type="button"
                    data-testid={`post-requirements-${post.id}`}
                    aria-haspopup="dialog"
                    onClick={() => setRequirementsPostId(post.id)}
                    className="flex min-h-[48px] min-w-0 flex-1 flex-col items-start justify-center gap-[3px] text-start"
                  >
                    <span className="max-w-full break-words text-sm">{post.value}</span>
                    {post.requirements?.length ? (
                      <RequirementChips requirements={post.requirements} showLevel className="flex-wrap" />
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs leading-[18px] text-muted-foreground">
                        <IconPlus size={12} aria-hidden="true" />
                        {t("requirements")}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={t("editPostName")}
                    title={t("editPostName")}
                    onClick={() => {
                      setEditingPostId(post.id);
                      setEditingPostName(post.value);
                    }}
                    className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <IconPencil size={16} className="text-muted-foreground" />
                  </button>
                  {deleteConfirmPostId === post.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          onRemovePost(post.id);
                          setDeleteConfirmPostId(null);
                        }}
                        aria-label={t("deletePostConfirm")}
                        className="p-2 rounded-control bg-destructive/10 hover:bg-destructive/20 min-h-[44px] min-w-[44px] flex items-center justify-center"
                      >
                        <IconCheck size={16} className="text-destructive" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirmPostId(null)}
                        aria-label={t("deletePostCancel")}
                        className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                      >
                        <IconX size={16} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={t("delete")}
                      title={t("delete")}
                      onClick={() => setDeleteConfirmPostId(post.id)}
                      className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                    >
                      <IconTrash size={16} className="text-muted-foreground" />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        )}
      </div>

      {/* Pro tip */}
      <p className="text-xs text-muted-foreground/60 text-center">
        {t("proTipDesktop")}
      </p>

      {/* Add post FAB */}
      <button
        type="button"
        onClick={onAddPost}
        aria-label={t("addPost")}
        title={t("addPost")}
        data-testid="posts-add-fab"
        className="fixed bottom-[calc(120px+env(safe-area-inset-bottom,0px))] end-4 w-14 h-14 bg-primary text-primary-foreground rounded-full shadow-lg flex items-center justify-center active:scale-95 transition-transform z-10"
      >
        <IconPlus size={24} />
      </button>
    </div>
    {requirementsPost && (
      <BottomSheet label={t("requirementsFor", { name: requirementsPost.value })} onClose={closeRequirements}>
        <RequirementsEditor rosterId={activeRosterId} postId={requirementsPost.id} onClose={closeRequirements} touch />
      </BottomSheet>
    )}
    </>
  );
}
