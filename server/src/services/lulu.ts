import axios from "axios";

type PrintOrder = {
  projectId: string;
  pdf: Buffer;
  pageCount: number;
  shippingAddress: {
    name?: string;
    line1?: string;
    city?: string;
    state?: string;
    country?: string;
    postal_code?: string;
  } | null;
};

/** Uploads the book to Lulu and orders one copy. Returns Lulu's job id. */
export async function orderPrint({ projectId, pdf, pageCount, shippingAddress }: PrintOrder) {
  // Authenticate with Lulu API
  const base64LuluKey = `${process.env.LULU_BASE_ENCODED_KEY}`;
  const luluTokenResponse = await axios.post(
    "https://api.sandbox.lulu.com/auth/realms/glasstree/protocol/openid-connect/token",
    new URLSearchParams({ grant_type: "client_credentials" }),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: base64LuluKey,
      },
    }
  );
  const luluAccessToken = luluTokenResponse.data.access_token;
  // Upload PDF to Lulu
  const formData = new FormData();
  formData.append(
    "file",
    new Blob([new Uint8Array(pdf)]),
    `book-${projectId}.pdf`
  );

  const uploadResponse = await axios.post(
    "https://api.lulu.com/files/",
    formData,
    {
      headers: {
        Authorization: `Bearer ${luluAccessToken}`,
        "Content-Type": "multipart/form-data",
      },
    }
  );
  const fileId = uploadResponse.data.id;
  // Create print job
  const printJobResponse = await axios.post(
    "https://api.lulu.com/print-jobs/",
    {
      line_items: [
        {
          page_count: pageCount,
          product: "PAPERBACK_60X90_40", // 6x9 paperback, adjust as needed
          file: fileId,
        },
      ],
      shipping_address: {
        name: shippingAddress?.name || "Customer Name",
        street_line_1: shippingAddress?.line1 || "123 Main St",
        city: shippingAddress?.city || "Anytown",
        state_code: shippingAddress?.state || "NY",
        country_code: shippingAddress?.country || "US",
        postal_code: shippingAddress?.postal_code || "12345",
      },
      shipping_level: "EXPRESS", // Adjust as needed
    },
    {
      headers: {
        Authorization: `Bearer ${luluAccessToken}`,
        "Content-Type": "application/json",
      },
    }
  );
  return String(printJobResponse.data.id);
}
