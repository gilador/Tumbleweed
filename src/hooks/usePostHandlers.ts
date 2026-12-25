import { useState, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useRecoilState } from "recoil";
import { shiftState, getActiveRosterFromState, updateActiveRoster } from "../stores/shiftStore";
import { useMultiSelect } from "../stores/selectionStore";
import { UniqueString } from "../models/index";
import { insertPost, removePosts } from "../service/postRows";
import { trackEvent } from "../lib/analytics";
import { demoLimitReached, limitDemoName, trackDemoAction } from "../lib/demoActions";

export function usePostHandlers() {
  const { t } = useTranslation();
  const [recoilState, setRecoilState] = useRecoilState(shiftState);
  const {
    multiSelected,
    multiSelectKind,
    enterMulti,
    exitMulti,
    toggleInMulti,
  } = useMultiSelect();
  const [newPostName, setNewPostName] = useState("");
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingPostName, setEditingPostName] = useState("");
  const [justAddedPostId, setJustAddedPostId] = useState<string | null>(null);
  const lastCheckedPostRef = useRef<number | null>(null);

  // Derive legacy checkedPostIds shape from the kind-aware multi-select atom.
  const checkedPostIds: string[] =
    multiSelectKind === "posts" && multiSelected
      ? Array.from(multiSelected)
      : [];

  /** Returns the new post's name (null at the demo's limit). */
  const addPost = (): string | null => {
    const activeRoster = getActiveRosterFromState(recoilState);
    if (demoLimitReached("posts", activeRoster.posts?.length || 0)) return null;
    const postName =
      limitDemoName(newPostName.trim()) || t("defaultPost", { n: (activeRoster.posts?.length || 0) + 1 });

    const newPostData: UniqueString = {
      id: `post-${Date.now()}`,
      value: postName,
    };

    setNewPostName("");

    // The new post goes first; its assignment and availability rows go at the same index (0).
    setRecoilState((prev) => insertPost(prev, getActiveRosterFromState(prev).id, newPostData, 0));

    setJustAddedPostId(newPostData.id);
    trackEvent("post-add", {
      totalAfter: (activeRoster.posts?.length || 0) + 1,
    });
    trackDemoAction("add-post");
    return postName; // Return the post name for toast notification
  };

  const handlePostEdit = (postId: string, typedName: string) => {
    const newName = limitDemoName(typedName);
    const activeRoster = getActiveRosterFromState(recoilState);
    const prevPost = (activeRoster.posts || []).find((p) => p.id === postId);
    if (prevPost && prevPost.value !== newName) {
      trackEvent("post-rename", { from: prevPost.value, to: newName });
    }
    setRecoilState((prev) =>
      updateActiveRoster(prev, (r) => ({
        ...r,
        posts: (r.posts || []).map((post) =>
          post.id === postId ? { ...post, value: newName } : post
        ),
      }))
    );
  };

  const savePostEdit = () => {
    if (!editingPostId || !editingPostName.trim()) return;
    const newName = limitDemoName(editingPostName.trim());

    setRecoilState((prev) =>
      updateActiveRoster(prev, (r) => ({
        ...r,
        posts: (r.posts || []).map((post) =>
          post.id === editingPostId
            ? { ...post, value: newName }
            : post
        ),
      }))
    );
    setEditingPostId(null);
    setEditingPostName("");
  };

  const handlePostCheck = (postId: string, event?: React.MouseEvent) => {
    const activeRoster = getActiveRosterFromState(recoilState);
    const allPostIds = activeRoster.posts?.map((p) => p.id) || [];

    if (event?.shiftKey && lastCheckedPostRef.current !== null) {
      const currentIndex = allPostIds.indexOf(postId);
      const start = Math.min(lastCheckedPostRef.current, currentIndex);
      const end = Math.max(lastCheckedPostRef.current, currentIndex);
      const rangeIds = allPostIds.slice(start, end + 1);
      const existing =
        multiSelectKind === "posts" && multiSelected
          ? Array.from(multiSelected)
          : [];
      const merged = Array.from(new Set([...existing, ...rangeIds]));
      enterMulti(merged, "posts");
    } else if (multiSelectKind === "posts") {
      // Already in posts multi: add this id (toggle no-ops if already present).
      if (!multiSelected?.has(postId)) toggleInMulti(postId);
    } else {
      enterMulti([postId], "posts");
    }
    lastCheckedPostRef.current = allPostIds.indexOf(postId);
  };

  const handlePostUncheck = (postId: string) => {
    if (multiSelectKind === "posts" && multiSelected?.has(postId)) {
      toggleInMulti(postId);
    }
  };

  const handlePostCheckAll = (allWasClicked: boolean) => {
    const activeRoster = getActiveRosterFromState(recoilState);
    if (allWasClicked) {
      const allPostIds = activeRoster.posts?.map((post) => post.id) || [];
      enterMulti(allPostIds, "posts");
    } else {
      exitMulti();
    }
  };

  const removeSinglePost = (postId: string) => {
    trackEvent("post-delete-single", {});
    setRecoilState((prev) => removePosts(prev, getActiveRosterFromState(prev).id, [postId]));
  };

  const handleRemovePosts = (postIdsToRemove: string[]) => {
    setRecoilState((prev) => removePosts(prev, getActiveRosterFromState(prev).id, postIdsToRemove));
    exitMulti();
  };

  const consumeJustAddedPostId = () => {
    const id = justAddedPostId;
    if (id !== null) setJustAddedPostId(null);
    return id;
  };

  return {
    newPostName,
    setNewPostName,
    editingPostId,
    setEditingPostId,
    editingPostName,
    setEditingPostName,
    checkedPostIds,
    justAddedPostId,
    consumeJustAddedPostId,
    addPost,
    handlePostEdit,
    savePostEdit,
    handlePostCheck,
    handlePostUncheck,
    handlePostCheckAll,
    handleRemovePosts,
    removeSinglePost,
  };
}
