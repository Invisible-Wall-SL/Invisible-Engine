// The Rigger asks before an open, a create or an import replaces a rig with unsaved edits in its own
// dialog (`confirmLeaveRig` in view.html: 💾 Save, then …, Don't save, Cancel), not a browser confirm.
// A spike that stubs `window.confirm` evaluates this in the page too, and the dialog is answered as
// the confirm would be:
//
//   await evaluate(answerLeaveRig());                  // every prompt: Don't save
//   await evaluate(answerLeaveRig('window.__answer')); // read per prompt: true = Don't save,
//                                                      // false = Cancel, "save" = 💾, else left open
//
// Each prompt is pushed to `window.__asked` (made if missing) as
// "dialog: <title> | <message> | <kept note> | <💾 button>". Evaluate it again after a reload.

/** A page expression that answers the Rigger's unsaved-rig dialog by `answer`, an expression read per prompt. */
export const answerLeaveRig = (answer = 'true') => `(() => {
	const leave = document.getElementById("leaveRigModal");
	if (!leave) return false;
	window.__asked = window.__asked || [];
	let shown = false;
	new MutationObserver(() => {
		if (!leave.classList.contains("open")){ shown = false; return; }
		if (shown) return;
		shown = true;
		const t = (id) => document.getElementById(id).textContent;
		window.__asked.push("dialog: " + [t("leaveRigTitle"), t("leaveRigMsg"), t("leaveRigKept"), t("leaveRigSave")].join(" | "));
		const id = { true: "leaveRigDiscard", false: "leaveRigCancel", save: "leaveRigSave" }[String(${answer})];
		if (id) document.getElementById(id).click();
	}).observe(leave, { attributes: true, attributeFilter: ["class"] });
	return true;
})()`;
