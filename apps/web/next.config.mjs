export default {poweredByHeader:false, async headers(){return [{source:"/:path*",headers:[{key:"X-Frame-Options",value:"DENY"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"same-origin"},{key:"Content-Security-Policy",value:"frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},{key:"Permissions-Policy",value:"camera=(), microphone=(), geolocation=(self)"}]}]},async rewrites(){return ["/documents","/documents/:id","/bank","/releases/:app/:version","/operations","/catalog","/work","/challenge","/security","/market-api","/account","/areas/:pin","/portal/:role"].map(source=>({source,destination:"http://127.0.0.1:3001"+source}))}}















