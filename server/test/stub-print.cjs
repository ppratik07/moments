// Test preload: stands in for the PDF service and the printer (Lulu), so no
// real order can be placed. Every other request goes through unchanged.
const axios = require("axios");
const { get, post } = axios;
let jobs = 1000;

axios.get = (url, ...rest) =>
  String(url).includes("/api/pdf/")
    ? Promise.resolve({ data: Buffer.from("%PDF-stub") })
    : get.call(axios, url, ...rest);

axios.post = (url, ...rest) => {
  if (!String(url).includes("lulu.com")) return post.call(axios, url, ...rest);
  if (String(url).endsWith("/print-jobs/")) {
    console.log("STUB print job");
    return Promise.resolve({ data: { id: ++jobs } }); // Lulu ids are numbers
  }
  return Promise.resolve({ data: { id: "file", access_token: "token" } });
};
