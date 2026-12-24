import { useRecoilState } from "recoil";
import { shiftState, updateActiveRoster } from "../stores/shiftStore";

export function useAssignmentHandlers() {
  const [recoilState, setRecoilState] = useRecoilState(shiftState);

  const handleAssignmentChange = (
    postIndex: number,
    hourIndex: number,
    userId: string | null
  ) => {
    setRecoilState((prevState) => {
      return updateActiveRoster(prevState, (roster) => {
        const newAssignments = roster.assignments.map((row) => [...row]);
        // The matrix may be empty or ragged (e.g. manual assign before auto-assign): pad rows/cells.
        while (newAssignments.length <= postIndex) newAssignments.push([]);
        const row = newAssignments[postIndex];
        while (row.length <= hourIndex) row.push(null);
        const originalUserIdInSlot = row[hourIndex];
        row[hourIndex] = userId;

        const newManuallyEditedSlots = { ...roster.manuallyEditedSlots };
        const slotKey = `${postIndex}-${hourIndex}`;

        const newCustomCellDisplayNames = { ...roster.customCellDisplayNames };
        // `in`, not truthiness: clearing a cell stores an empty-string name, which must not outlive a new assignment.
        if (slotKey in newCustomCellDisplayNames) {
          delete newCustomCellDisplayNames[slotKey];
        }

        if (originalUserIdInSlot !== userId) {
          const existingEdit = newManuallyEditedSlots[slotKey];
          if (existingEdit) {
            if (userId === existingEdit.originalUserId) {
              delete newManuallyEditedSlots[slotKey];
            } else {
              newManuallyEditedSlots[slotKey] = {
                ...existingEdit,
                currentUserId: userId,
              };
            }
          } else {
            newManuallyEditedSlots[slotKey] = {
              originalUserId: originalUserIdInSlot,
              currentUserId: userId,
            };
          }
        }

        return {
          ...roster,
          assignments: newAssignments,
          manuallyEditedSlots: newManuallyEditedSlots,
          customCellDisplayNames: newCustomCellDisplayNames,
        };
      });
    });
  };

  const handleAssignmentNameUpdate = (
    postIndex: number,
    hourIndex: number,
    newUserName: string,
    /** Set by pickers that choose a real person: two people may share a name. */
    userId?: string
  ) => {
    if (newUserName === "" && !userId) {
      handleAssignmentChange(postIndex, hourIndex, null);
      return;
    }
    const userToAssign = recoilState.userShiftData?.find((userData) =>
      userId ? userData.user.id === userId : userData.user.name === newUserName
    );
    const slotKey = `${postIndex}-${hourIndex}`;

    if (userToAssign) {
      handleAssignmentChange(postIndex, hourIndex, userToAssign.user.id);
    } else {
      setRecoilState((prevState) => {
        return updateActiveRoster(prevState, (roster) => {
          const newCustomCellDisplayNames = {
            ...roster.customCellDisplayNames,
            [slotKey]: newUserName,
          };

          const officialAssignmentInSlot =
            roster.assignments[postIndex][hourIndex];
          const newManuallyEditedSlots = { ...roster.manuallyEditedSlots };

          const existingEdit = newManuallyEditedSlots[slotKey];
          if (existingEdit) {
            if (
              newUserName ===
              prevState.userShiftData?.find(
                (u) => u.user.id === existingEdit.originalUserId
              )?.user.name
            ) {
              delete newManuallyEditedSlots[slotKey];
              delete newCustomCellDisplayNames[slotKey];
            } else {
              newManuallyEditedSlots[slotKey] = {
                originalUserId: existingEdit.originalUserId,
                currentUserId: officialAssignmentInSlot,
              };
            }
          } else if (officialAssignmentInSlot !== null || newUserName !== "") {
            newManuallyEditedSlots[slotKey] = {
              originalUserId: officialAssignmentInSlot,
              currentUserId: officialAssignmentInSlot,
            };
          }

          return {
            ...roster,
            customCellDisplayNames: newCustomCellDisplayNames,
            manuallyEditedSlots: newManuallyEditedSlots,
          };
        });
      });
    }
  };

  const handleClearAllAssignments = () => {
    setRecoilState((prevState) => {
      return updateActiveRoster(prevState, (roster) => {
        const newAssignments = (roster.assignments || []).map((row) =>
          row.map(() => null)
        );
        return {
          ...roster,
          assignments: newAssignments,
          manuallyEditedSlots: {},
          customCellDisplayNames: {},
        };
      });
    });
  };

  return {
    handleAssignmentChange,
    handleAssignmentNameUpdate,
    handleClearAllAssignments,
  };
}
