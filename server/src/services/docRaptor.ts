import axios from "axios";

/** Turns the book's HTML into a PDF. The caller checks `status`. */
export async function renderPdf(html: string) {
  const docRaptorRequest = {
    user_credentials: process.env.DOCRAPTER_API_KEY,
    doc: {
      document_content: html,
      type: "pdf",
      test: process.env.NODE_ENV !== "production",
      prince_options: {
        media: "print",
        baseurl:
          process.env.R2_ENDPOINT ||
          "https://memorylane.db134517dd79f4a26d091b4dcda7e499.r2.cloudflarestorage.com",
      },
    },
  };

  return axios.post(
    "https://api.docraptor.com/docs",
    docRaptorRequest,
    { responseType: "arraybuffer", validateStatus: () => true }
  );
}
