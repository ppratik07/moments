// Test preload: stands in for the PDF services, the printer (Lulu) and the
// mail service, so nothing real is ordered or sent.
const axios = require("axios");
const { get, post } = axios;
let jobs = 1000;

axios.get = (url, ...rest) =>
  String(url).includes("/api/pdf/")
    ? Promise.resolve({ data: Buffer.from("%PDF-stub") })
    : get.call(axios, url, ...rest);

const realFetch = global.fetch;
global.fetch = (url, options) => {
  if (!String(url).includes("api.resend.com")) return realFetch(url, options);
  const { to, subject, html } = JSON.parse(options.body);
  console.log("STUB email " + JSON.stringify({ to, subject, html }));
  return Promise.resolve(Response.json({ id: "email" }));
};

axios.post = (url, ...rest) => {
  if (String(url).includes("docraptor.com")) {
    return Promise.resolve({ status: 200, data: Buffer.from("%PDF-docraptor") });
  }
  if (!String(url).includes("lulu.com")) return post.call(axios, url, ...rest);
  if (String(url).endsWith("/print-jobs/")) {
    console.log("STUB print job");
    return Promise.resolve({ data: { id: ++jobs } }); // Lulu ids are numbers
  }
  return Promise.resolve({ data: { id: "file", access_token: "token" } });
};
