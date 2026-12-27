# Moments - A Collaborative Photo Book Creator

Moments is a web application that allows users to create beautiful, collaborative photo books for special occasions. Invite friends and family to contribute their photos and messages to create a unique and personalized gift.

## ✨ Features

- **User Authentication**: Secure sign-up and login functionality using Clerk.
- **Project Creation**: Easily start a new photo book project for any occasion.
- **Collaborative Contributions**: Invite others to add their personal touch with photos and messages.
- **Image Uploads**: A simple interface for uploading and managing photos.
- **Customizable Layouts**: Choose from a variety of page layouts to best showcase your memories.
- **Live Book Preview**: See how your book will look in real-time as you and others contribute.
- **PDF for dowload and Printing**: A seamless and secure process for download your pdf photo book and later print it.
- **User Dashboard**: Manage your projects and contributions all in one place.
- **Tawk.to Chat Support**: Integrated chat support for immediate assistance.

## 🛠️ Tech Stack

### Frontend

- **Framework**: [Next.js](https://nextjs.org/)
- **Language**: [TypeScript](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS](https://tailwindcss.com/)
- **UI Components**: [shadcn/ui](https://ui.shadcn.com/)
- **State Management**: [Zustand](https://zustand-demo.pmnd.rs/)
- **Authentication**: [Clerk](https://clerk.com/)

### Backend

- **Runtime**: [Node.js](https://nodejs.org/)
- **Framework**: [Express.js](https://expressjs.com/)
- **ORM**: [Prisma](https://www.prisma.io/)
- **Database**: [PostgreSQL](https://www.postgresql.org/)

## 🚀 Getting Started

To get the project up and running locally, follow these simple steps.

### Prerequisites

Make sure you have the following installed on your machine:
- [Node.js](https://nodejs.org/en/) (v18 or later)
- [npm](https://www.npmjs.com/) or [yarn](https://yarnpkg.com/)
- [PostgreSQL](https://www.postgresql.org/download/)

### Backend Setup

1.  **Navigate to the server directory:**
    ```bash
    cd server
    ```

2.  **Install dependencies:**
    ```bash
    npm install
    ```

3.  **Set up environment variables:**
    Create a `.env` file in the `server` directory and add the following:
    ```
    DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE"
    ```
    Replace the values with your PostgreSQL connection details.

4.  **Run database migrations:**
    ```bash
    npx prisma migrate dev
    ```

5.  **Seed the database (optional):**
    ```bash
    npx prisma db seed
    ```

6.  **Start the backend server:**
    ```bash
    npm run start
    ```
    The backend server will be running on `http://localhost:8080` according to the PORT specified in environment values.
7.  **For Upload Images**
     ```bash
     NEXT_PUBLIC_R2_ACCESS_KEY_ID=''
     NEXT_PUBLIC_R2_SECRET_ACCESS_KEY=''
     NEXT_PUBLIC_R2_BUCKET_NAME=''
     NEXT_PUBLIC_AWS_REGION=''
     NEXT_PUBLIC_R2_ACCOUNT_ID=''
     NEXT_PUBLIC_UPLOAD_ENDPOINT=''
     NEXT_PULIC_IMAGE_R2_URL=''
     ```
### Frontend Setup

1.  **Navigate to the moments (frontend) directory:**
    ```bash
    cd moments
    ```

2.  **Install dependencies:**
    ```bash
    npm install --force
    ```

3.  **Set up environment variables:**
    Copy the `.env.example` to a new file named `.env.local` and add the necessary Clerk environment variables. You can find these in your Clerk dashboard.
    ```
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=your_clerk_publishable_key
    CLERK_SECRET_KEY=your_clerk_secret_key

    NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
    NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
    NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL=/dashboard
    NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL=/dashboard
    ```

4.  **Start the frontend development server:**
    ```bash
    npm run dev
    ```
    The application will be running on `http://localhost:3000`.

## Chrome Extension (Additional Feature)
You can use Moments as a Chrome extension for quick access.

📦 **Using the Extension**

1 Clone the repository.

2 Open Chrome → go to Extensions → Developer Mode → Load Unpacked.

3 Select the Chrome extension folder directly from the cloned repo.

4 Pin the extension to your browser.

5 Click the extension icon anytime to open Moments quickly.


## 📁 Project Structure

The project is organized into two main parts:
-   `chrome-extension`:Contains the Chrome extension folder with manifest.json, icons, and scripts for quick access to Moments.
-   `moments/`: The Next.js frontend application.
    -   `app/`: Contains all the routes and pages.
    -   `components/`: Shared React components.
    -   `hooks/`: Custom React hooks.
    -   `lib/`: Utility functions.
    -   `store/`: Zustand store for state management.
-   `server/`: The Node.js/Express backend server.
    -   `prisma/`: Database schema and migrations.
    -   `src/`: Source code for the server.
        -   `routes/`: API routes.
        -   `services/`: Business logic.

## 📄 License

This project is licensed under the terms of the LICENSE file.

## 360° Memory Spaces

Upload a 360° (equirectangular) panorama at `/spaces`, place text, photo, audio and video memories inside it, and share it with an optional password.

- **Database:** run `npm run db:migrate` in `server/` before deploying.
- **Private media (recommended in production):** set `R2_PRIVATE_BUCKET_NAME` to an R2 bucket with public access turned off. Without it, space files are stored in `R2_BUCKET_NAME` under unguessable keys that the API never discloses.
- **Local development:** files are stored in `server/private-uploads/`.
- **Tests:** `TEST_DATABASE_URL=postgresql://... npm test` in `server/`, using a disposable database only.

## AI features (Azure OpenAI)

Writing help suggests captions, polishes messages and drafts notes. It stays switched off until all three settings are filled in for the server:

- `AZURE_OPENAI_ENDPOINT` (for example `https://my-resource.openai.azure.com`)
- `AZURE_OPENAI_API_KEY`
- `AZURE_OPENAI_DEPLOYMENT` (the name of your deployment; the model must support structured outputs)

## Photo sorting

On the contribution page, **Sort my photos** takes up to 40 photos and suggests pages for them.

- **By date, and duplicates:** worked out in the browser. No setup needed.
- **By scene:** uses Azure OpenAI, and stays off until `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` are set in `server/.env`. The deployment must be a model that accepts images and structured outputs. Small copies of the photos are sent to Azure after the contributor agrees.
- **Tests:** `node --test test/photo-sort.test.mjs` in `server/`. No database or keys needed.

## Photo enhancements

On the contribution page, click a photo and choose **Enhance** to correct its light, revive faded colours, remove dust and fine scratches, or blur or replace the background behind people. Everything is optional, and the original is kept in the photo's `original.url`.

- Runs in the contributor's browser. No AI service or settings are needed, and the photo is only uploaded once, when it is saved.
- It adjusts the photo and never generates new detail, so it cannot repair tears or missing parts.
- Background detection uses MediaPipe, served from `/vision`. `scripts/copy-vision.mjs` copies it there before `npm run dev` and `npm run build`.
- `@mediapipe/tasks-vision` is pinned to 0.10.32 on purpose: later versions such as 1.5.0 send usage metrics to Google.

## Arranging the book

**Memory Book > Arrange Book** suggests a page order and layouts, which the owner can review, change and save. A book keeps its original order until an arrangement is saved.

- **Database:** run `npm run db:migrate` in `server/` before deploying.
- **Quick arrange:** simple rules, no setup needed.
- **Suggest with AI:** uses the Azure OpenAI settings above, for up to 150 pages and 50 photos. The deployment must accept images and structured outputs. The owner is asked first; content marked to stay out of the online book is not sent.
- **Layouts** are defined once, in `server/src/services/bookLayouts.ts`, and drawn from there by the PDF, the preview and the arranging screen.

## Memory pages

**Memory Book > Memory Pages** adds an optional introduction, timeline and highlights page to the book. Nothing is printed until the owner saves it.

- **Database:** run `npm run db:migrate` in `server/` before deploying.
- **Without AI:** a starter introduction, sentences that mention a year, and one sentence per contributor.
- **Draft with AI:** uses the Azure OpenAI settings above. The owner is asked first. Photos, left-out pages and contributions marked to stay out of the online book are not sent.
- **Accuracy:** the server drops AI highlights that are not word for word in the note they are credited to, and timeline moments with numbers that are not in their note. The introduction cannot be checked this way, so owners should read it.
- If a contributor's page is changed, deleted or left out, highlights that no longer match are not printed.

## Server settings used by access control

- `DOCRAPTER_API_KEY` (required for PDF download; there is no built-in fallback)
- `BOOK_PRICE_PAISE` (optional, default `9900`; must match the amount the frontend requests)
- `POSTGRES_PASSWORD` (required by `docker-compose.yml`; there is no default)
