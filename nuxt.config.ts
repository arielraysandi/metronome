import tailwindcss from "@tailwindcss/vite";

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  ssr: false,

  runtimeConfig: {
    public: {
      baseURL: "",
    },
  },

  app: {
    head: {
      meta: [
        { 
          name: "viewport", 
          content: "width=device-width, initial-scale=1, shrink-to-fit=no" 
        },
        {
          "charset": "utf-8"
        },
      ],
      link: [
        { rel: "icon", type: "image/x-icon", href: "/favicon.ico" },
      ],
    },
  },

  vite: {
    plugins: [
      tailwindcss()
    ],
    server: {
      allowedHosts: true
    }
  },

  modules: [
    "@pinia/nuxt",
  ],

  pinia: {
    storesDirs: ["./stores/**"],
  },

  typescript: {
    strict: true
  },

  css: ["~/assets/css/main.css"],
})
