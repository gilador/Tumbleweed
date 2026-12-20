import { useState } from "react";
import { useTranslation } from "react-i18next";
import { UniqueString } from "../../models/index";
import { IconPlus, IconTrash, IconPencil, IconCheck, IconX } from "@tabler/icons-react";

// The activity range and the shift intensity live on the roster screen (ShiftTimesCard): they shape
// the roster, so changing them shows the effect at once. This tab is just the posts list.
interface SettingsTabProps {
  posts: UniqueString[];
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

  return (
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
        <div className="space-y-2">
          {posts.map((post) => (
            <div key={post.id} className="flex items-center gap-2 min-h-[44px]">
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
                    className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <IconCheck size={18} className="text-primary" />
                  </button>
                  <button
                    onClick={() => setEditingPostId(null)}
                    className="p-2 rounded-control hover:bg-accent min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <IconX size={18} />
                  </button>
                </>
              ) : (
                <>
                  <span className="flex-1 text-sm py-2">{post.value}</span>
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
                        className="p-2 rounded-control bg-destructive/10 hover:bg-destructive/20 min-h-[44px] min-w-[44px] flex items-center justify-center"
                      >
                        <IconCheck size={16} className="text-destructive" />
                      </button>
                      <button
                        onClick={() => setDeleteConfirmPostId(null)}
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
        className="fixed bottom-20 end-4 w-14 h-14 bg-primary text-primary-foreground rounded-full shadow-lg flex items-center justify-center active:scale-95 transition-transform z-10"
      >
        <IconPlus size={24} />
      </button>
    </div>
  );
}
