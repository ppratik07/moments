'use client';
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { Header } from '@/components/landing/Header';
import { Footer } from '@/components/landing/Footer';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { PDF_PRICE, SUPPORT_EMAIL } from '@/utils/site';

interface FAQItem {
  question: string;
  answer: string;
}

const faqData: FAQItem[] = [
  {
    question: 'What is MemoryLane?',
    answer: 'MemoryLane helps a group make one memory book together. You share a link, everyone adds photos and messages, and you download the finished book as a PDF. It works well for birthdays, weddings, retirements and other occasions.'
  },
  {
    question: 'How do I create my first project?',
    answer: 'Sign up, start a new project from your dashboard, choose an occasion and add a cover photo. Then share your link with the people you want to contribute.'
  },
  {
    question: 'Is there a limit to the number of projects I can create?',
    answer: 'No. Creating projects and collecting contributions is free. You only pay for the books you download.'
  },
  {
    question: 'How many people can contribute to a single project?',
    answer: 'As many as you like. We do not limit the number of contributors.'
  },
  {
    question: 'Do contributors need an account to participate?',
    answer: 'No. They open your link, add their photos and messages, and leave their name and email so you know who wrote what.'
  },
  {
    question: 'How do I share my project with contributors?',
    answer: 'Copy the link from your project page and send it by text, email or any chat app. For events, the photo booth also gives you a QR code guests can scan.'
  },
  {
    question: 'What types of photos can I upload?',
    answer: 'JPG, PNG and WebP photos of up to 5 MB each work best. Larger, sharper photos look better in the finished book.'
  },
  {
    question: 'Is there a limit to how many photos I can add?',
    answer: 'Each page holds up to four photos, depending on its layout. Contributors can add more pages if they have more to share.'
  },
  {
    question: 'Can I add messages or text to the book?',
    answer: 'Yes. Contributors can add messages, captions and headings. You can also add an introduction, a timeline and a page of highlights.'
  },
  {
    question: 'Can I customize the layout of my book?',
    answer: 'Yes. Contributors choose a layout for each page, and you can change the layout and order of the pages before you download the book.'
  },
  {
    question: 'What cover options are available?',
    answer: 'You can add your own cover photo, a title and a short description.'
  },
  {
    question: 'What payment methods do you accept?',
    answer: 'Payments are handled by Razorpay. The cards and other payment methods available to you are shown at checkout.'
  },
  {
    question: 'How much does a memory book cost?',
    answer: `Creating a book and collecting contributions is free. Downloading the finished PDF costs ${PDF_PRICE} per book. You pay once for each book and can download it again later.`
  },
  {
    question: 'Do you print and ship books?',
    answer: 'Not at the moment. You get the finished book as a PDF, which you can share, keep, or take to a print shop yourself.'
  },
  {
    question: 'What if I encounter technical issues?',
    answer: `Email us${SUPPORT_EMAIL ? ` at ${SUPPORT_EMAIL}` : ''} and tell us what happened, and which book it was if you can.`
  },
  {
    question: 'Is my data secure?',
    answer: 'Your account is protected by sign-in, and only you can open the finished book from your account. Anyone with your contribution link can add to the book, so share it only with people you trust. We use a few services to run MemoryLane, such as payments and storage. They are listed in our Privacy Policy. We do not sell your data.'
  }
];

const FAQPage = () => {
  const { isSignedIn } = useCurrentUser();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const toggleFAQ = (index: number) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header isSignedIn={isSignedIn ?? false} />

      <main className="flex-grow bg-gradient-to-b from-accent/30 to-background mt-20">
        <div className="container mx-auto px-4 py-8">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center max-w-3xl mx-auto mb-12"
          >
            <div className="flex items-center justify-center gap-3 mb-4">
              <h1 className="text-3xl md:text-5xl font-bold">Frequently Asked Questions</h1>
            </div>
            <p className="text-base md:text-xl text-muted-foreground">
              Find answers to common questions about MemoryLane
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="max-w-4xl mx-auto space-y-3"
          >
            {faqData.map((faq, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.4, delay: index * 0.05 }}
                className="bg-white rounded-lg border border-border shadow-sm hover:shadow-md transition-shadow overflow-hidden"
              >
                <button
                  onClick={() => toggleFAQ(index)}
                  className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-accent/50 transition-colors"
                >
                  <h3 className="text-base md:text-lg font-semibold text-foreground flex-1 pr-4">
                    {faq.question}
                  </h3>
                  <motion.div
                    animate={{ rotate: openIndex === index ? 180 : 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    <ChevronDown className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  </motion.div>
                </button>

                <AnimatePresence>
                  {openIndex === index && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: 'easeInOut' }}
                      className="overflow-hidden"
                    >
                      <div className="px-6 pb-4 pt-2 text-sm md:text-base text-muted-foreground leading-relaxed border-t border-border">
                        {faq.answer}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.6 }}
            className="max-w-4xl mx-auto mt-16 text-center bg-white rounded-lg border border-border p-8 shadow-sm"
          >
            <h2 className="text-2xl font-bold mb-3">Still have questions?</h2>
            <p className="text-muted-foreground mb-6">
              We are happy to help with your memory book.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              {SUPPORT_EMAIL && (
                <a
                  href={`mailto:${SUPPORT_EMAIL}`}
                  className="px-6 py-3 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors font-medium"
                >
                  Contact Support
                </a>
              )}
              <Link
                href="/"
                className="px-6 py-3 bg-white text-foreground border border-border rounded-lg hover:bg-accent transition-colors font-medium"
              >
                Back to Home
              </Link>
            </div>
          </motion.div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default FAQPage;
