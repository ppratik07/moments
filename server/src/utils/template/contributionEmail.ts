const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** Thanks a contributor. The book's name is typed by its owner, so it is escaped. */
export const contributionEmail = (projectName: string): string => `
  <div style="font-family: Arial, sans-serif; padding: 20px;">
    <p>Thank you for sharing your memories on <strong>MemoryLane</strong>!
      Your contribution has been successfully submitted for <strong>${esc(projectName)}</strong>.</p>
    <p>We appreciate your time and effort in helping make this keepsake special.</p>
    <br>
    <p>Warm regards,<br>The MemoryLane Team</p>
  </div>`;
