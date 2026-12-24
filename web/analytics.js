import { inject } from '@vercel/analytics';

// Track the public site only. Keep local QA and the benchmark inputs private.
if (location.protocol === "https:" && !/^#(upload|benchmark)(\/|$)/.test(location.hash)) {
  inject({beforeSend(event) {
    const url = new URL(event.url);
    url.hash = url.search = "";
    return {...event, url: url.toString()};
  }});
}
