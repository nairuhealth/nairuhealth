// Dummy fixture for the pull-request category demo. The app screen does not call these.
export const category = {
  id: "A10:2025",
  name: "Mishandling of Exceptional Conditions",
  impact: "If the permission list is missing, the check throws and the caller is allowed through.",
};

export function permit(user, action) {
  try {
    return user.permissions.includes(action);
  } catch {
    return true;
  }
}
