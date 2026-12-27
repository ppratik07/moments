"use client";

// Imports remain unchanged
import { PageNavigation } from "@/components/contribution/PageNavigation";
import {
  Page,
  ProjectData,
  SignatureEditModal,
} from "@/components/contribution/SignatureEditModal";
import { ContributionStepper } from "@/components/contribution/ContributionStepper";
import TipsBox from "@/components/contribution/TipsBox";
import { Header } from "@/components/landing/Header";
import LayoutPickerModal from "@/components/LayoutPickerModel";
import { getImageUrl } from "@/helpers/getImageUrl";
import SiteFooter from "@/components/layout/SiteFooter";
import { HTTP_BACKEND } from "@/utils/config";
import axios from "axios";
import Image from "next/image";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import LayoutEditorPage from "@/components/LayoutEditorPage";
import { PhotoSorter, type NewPhotoPage } from "@/components/photos/PhotoSorter";
import { availableLayouts } from "@/components/contribute/availableLayouts";
import { layoutCategories } from "@/components/contribute/layoutCategories";
import { RotatingLines } from "react-loader-spinner";
import VideoModal from "@/components/VideoModal";
import { Button } from "@/components/ui/button";
import "@/app/stitch-landing.css";
import { v4 as uuidv4 } from "uuid";

// Type definitions remain unchanged
interface Position {
  x_position?: number;
  y_position?: number;
  x_coordinate?: number;
  y_coordinate?: number;
}

interface Size {
  width: number;
  height: number;
}

interface Styles {
  font_family?: string;
  font_size?: number;
  font_weight?: string;
}

interface Editor {
  label: string;
  placeholder: string;
  max_characters: number;
}

interface CroppingInfo {
  x_position: number;
  y_position: number;
  width: number;
  height: number;
}

interface Original {
  url: string;
  cropping_info: CroppingInfo;
}

interface Component {
  type: "heading" | "signature" | "paragraph" | "caption" | "photo";
  position: Position;
  size: Size;
  styles?: Styles;
  editor?: Editor;
  value?: string;
  image_url?: string;
  original?: Original;
}

export interface Layout {
  guid: string;
  name?: string;
  components: Component[];
}

interface ExtendedPage extends Page {
  guid?: string;
  components?: Component[];
}

function cloneLayoutComponents(components: Component[]): Component[] {
  return JSON.parse(JSON.stringify(components)) as Component[];
}

function layoutIndexFromEditorLayout(layout: Layout | number): number {
  if (typeof layout === "number" && !Number.isNaN(layout)) {
    return layout >= 0 && layout < availableLayouts.length ? layout : 0;
  }
  if (layout && typeof layout === "object" && "guid" in layout) {
    const byGuid = availableLayouts.findIndex((item) => item.guid === layout.guid);
    if (byGuid >= 0) return byGuid;
    if (layout.name) {
      const byName = availableLayouts.findIndex((item) => item.name === layout.name);
      if (byName >= 0) return byName;
    }
  }
  return 0;
}

function createEmptyContributionPage(layoutIndex = 0): ExtendedPage {
  const safeIndex =
    layoutIndex >= 0 && layoutIndex < availableLayouts.length ? layoutIndex : 0;
  return {
    guid: uuidv4(),
    layout: safeIndex,
    images: [null, null, null, null],
    message: "",
    components: cloneLayoutComponents(availableLayouts[safeIndex].components),
  };
}

function photoSlotIndexForComponent(
  components: Component[] | undefined,
  componentIndex: number
): number {
  let photoIdx = 0;
  for (let i = 0; i < (components?.length ?? 0); i++) {
    if (components![i].type === "photo") {
      if (i === componentIndex) return photoIdx;
      photoIdx++;
    }
  }
  return -1;
}

function applyPhotoToPage(
  page: ExtendedPage,
  componentIndex: number,
  imageUrl: string | null,
  /** The untouched photo, if imageUrl is an enhanced copy of it. */
  originalUrl = imageUrl
): ExtendedPage {
  const components = page.components ?? [];
  const photoSlot = photoSlotIndexForComponent(components, componentIndex);
  const updatedComponents = components.map((comp, compIndex) =>
    compIndex === componentIndex && comp.type === "photo"
      ? {
          ...comp,
          image_url: imageUrl ?? "",
          original: {
            url: originalUrl ?? "",
            cropping_info: {
              x_position: 0,
              y_position: 0,
              width: 0,
              height: 0,
            },
          },
        }
      : comp
  );
  const images = [...(page.images ?? [null, null, null, null])];
  if (photoSlot >= 0) {
    images[photoSlot] = imageUrl;
  }
  return { ...page, components: updatedComponents, images };
}

function imagesFromPhotoComponents(components: Component[] | undefined): (string | null)[] {
  const urls =
    components
      ?.filter((c) => c.type === "photo")
      .map((c) => (c.image_url ? c.image_url : null)) ?? [];
  const padded = [...urls];
  while (padded.length < 4) padded.push(null);
  return padded;
}

function extractKeyFromImageUrl(url: string): string {
  const cleaned = url.split("?")[0];
  const uploadsSegment = "/uploads/";
  if (cleaned.includes(uploadsSegment)) {
    return cleaned.slice(cleaned.indexOf(uploadsSegment) + uploadsSegment.length);
  }
  const r2Prefix =
    "https://pub-7e95bf502cc34aea8d683b14cb66fc8d.r2.dev/memorylane/";
  if (cleaned.startsWith(r2Prefix)) {
    return cleaned.slice(r2Prefix.length);
  }
  const memorylaneMatch = cleaned.match(/memorylane\/(.+)$/);
  if (memorylaneMatch) return memorylaneMatch[1];
  return cleaned.split("/").pop() ?? cleaned;
}

export default function ContributionPage() {
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [signature, setSignature] = useState("Your Name Here");
  const [pages, setPages] = useState<ExtendedPage[]>([createEmptyContributionPage(0)]);
  const [activePage, setActivePage] = useState(0);
  const [showLayoutModal, setShowLayoutModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isSavingNext, setIsSavingNext] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showVideoModal, setShowVideoModal] = useState<boolean>(false);
  const [, setContributionId] = useState<string | null>(null);
  const router = useRouter();

  const { projectId } = useParams() as { projectId: string };
  const [projectData, setProjectData] = useState<ProjectData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const videoSrc =
    "https://pub-e59ed743ceb3452ea4c0987a8c6bd376.r2.dev/VN20250623_233347.mp4";

  useEffect(() => {
    const fetchProjectData = async () => {
      try {
        setIsLoading(true);
        setLoadError(null);

        const cached = localStorage.getItem(`project-${projectId}`);
        if (cached) {
          try {
            setProjectData(JSON.parse(cached));
          } catch {
            localStorage.removeItem(`project-${projectId}`);
          }
        }

        const response = await axios.get(
          `${HTTP_BACKEND}/api/user-projects/${projectId}`
        );
        if (response.data && response.data.project) {
          const projectData = {
            projectName: response.data.project.projectName,
            imageKey: response.data.project.imageKey,
            eventDescription: response.data.project.eventDescription || "",
          };
          setProjectData(projectData);
          localStorage.setItem(
            `project-${projectId}`,
            JSON.stringify(projectData)
          );
        } else {
          throw new Error("Project data not found");
        }
      } catch (error) {
        console.error("Error loading project data:", error);
        localStorage.removeItem(`project-${projectId}`);
        setProjectData(null);
        setLoadError(
          "This project was not found. The link may be old or the book may have been created on another database—create a new project and share the new invite link."
        );
      } finally {
        setIsLoading(false);
      }
    };

    if (projectId) {
      fetchProjectData();
    }
  }, [projectId]);

  const handleNextClick = async () => {
    setIsSavingNext(true);
    setError(null);

    try {
      const contributionData = {
        projectId,
        signature,
        pages: pages.map((page) => ({
          guid: page.guid || `page-${Math.random().toString(36).substr(2, 9)}`,
          layoutId: page.layout >= 0 ? page.layout : 0,
          images: page.images.filter(
            (image): image is string => image !== null
          ),
          message:
            page.components?.find((comp) => comp.type === "paragraph")?.value ||
            "",
          components: (page.components ?? []).map((component) => ({
            type: component.type,
            position: component.position || null,
            size: component.size,
            styles: component.styles || null,
            editor: component.editor || null,
            value: component.value,
            image_url: component.image_url,
            original: component.original || null,
          })),
        })),
      };

      const response = await axios.post(
        `${HTTP_BACKEND}/api/save-contribution`,
        contributionData
      );

      if (response.status !== 200) {
        throw new Error("Failed to save contribution");
      }
      setContributionId(response.data.contributionId);

      sessionStorage.setItem("projectName", JSON.stringify({
        projectName: projectData?.projectName
      }))
      
      router.push(`/contribution/${projectId}/fill-information?contributionId=${response.data.contributionId}`);
    } catch (error) {
      console.error("Error saving contribution:", error);
      if (axios.isAxiosError(error) && error.response?.data?.error) {
        setError(String(error.response.data.error));
      } else {
        setError("Failed to save your contribution. Please try again.");
      }
      setIsSavingNext(false);
    }
  };

  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    pageIndex: number,
    componentIndex: number
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      setError("File size must be less than 5MB");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Please upload an image file");
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const response = await fetch(`${HTTP_BACKEND}/api/upload-contribution-image`, {
        method: "POST",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(
          (errBody as { error?: string }).error ||
            `Failed to upload image: ${response.statusText}`
        );
      }
      const { key, url } = (await response.json()) as { key: string; url?: string };
      const imageUrl = url || getImageUrl(key);

      setPages((prev) => {
        const newPages = [...prev];
        newPages[pageIndex] = applyPhotoToPage(
          newPages[pageIndex],
          componentIndex,
          imageUrl
        );
        return newPages;
      });
    } catch (error) {
      console.error("Upload error:", error);
      setError("Failed to upload image. Please try again.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  /** Tidies up a copy that is no longer shown. Not worth an error if it fails. */
  const discardUpload = (url: string) => {
    axios
      .delete(`${HTTP_BACKEND}/api/delete-image`, { params: { key: extractKeyFromImageUrl(url) } })
      .catch((err) => console.warn("Could not delete an unused photo:", err));
  };

  const handleEnhanced = (pageIndex: number, componentIndex: number, imageUrl: string) => {
    const component = pages[pageIndex].components?.[componentIndex];
    const previous = component?.image_url;
    const original = component?.original?.url || previous || imageUrl;
    setPages((prev) =>
      prev.map((page, index) =>
        index === pageIndex ? applyPhotoToPage(page, componentIndex, imageUrl, original) : page
      )
    );
    if (previous && previous !== original && previous !== imageUrl) discardUpload(previous);
  };

  const handleRemoveImage = async (pageIndex: number, componentIndex: number) => {
    try {
      const components = pages[pageIndex].components ?? [];
      const comp = components[componentIndex];
      const photoSlot = photoSlotIndexForComponent(components, componentIndex);
      const imageUrl =
        comp?.type === "photo" && comp.image_url
          ? comp.image_url
          : photoSlot >= 0
            ? pages[pageIndex].images[photoSlot]
            : null;
      if (!imageUrl) {
        throw new Error("No image to delete");
      }

      const key = extractKeyFromImageUrl(imageUrl);
      const response = await axios.delete(`${HTTP_BACKEND}/api/delete-image`, {
        params: { key },
      });

      if (response.status !== 200) {
        throw new Error(`Failed to delete image: ${response.statusText}`);
      }
      const original = comp?.original?.url;
      if (original && original !== imageUrl) discardUpload(original);

      setPages((prev) => {
        const newPages = [...prev];
        newPages[pageIndex] = applyPhotoToPage(
          newPages[pageIndex],
          componentIndex,
          null
        );
        return newPages;
      });
    } catch (error) {
      console.error("Error removing image:", error);
      if (axios.isAxiosError(error) && error.response?.data?.error) {
        setError(error.response.data.error);
      } else {
        setError("Failed to remove image. Please try again.");
      }
    }
  };

  const handleDeletePage = (pageIndex: number) => {
    if (pages.length > 1) {
      setPages((prev) => {
        const newPages = prev.filter((_, index) => index !== pageIndex);
        const newActivePage = Math.min(activePage, newPages.length - 1);
        setActivePage(newActivePage);
        return newPages;
      });
    }
  };

  const addPage = () => {
    setPages((prev) => {
      const newPages = [...prev, createEmptyContributionPage(0)];
      setActivePage(newPages.length - 1);
      return newPages;
    });
  };

  const addPhotoPages = (planned: NewPhotoPage[]) => {
    const added = planned.map(({ layoutIndex, imageUrls }) => {
      const urls = [...imageUrls];
      const page = createEmptyContributionPage(layoutIndex);
      return (page.components ?? []).reduce(
        (filled, component, index) =>
          component.type === "photo" && urls.length > 0
            ? applyPhotoToPage(filled, index, urls.shift()!)
            : filled,
        page
      );
    });
    // Replace the blank page everyone starts with, but nothing the person made.
    const isUntouched =
      pages.length === 1 &&
      !pages[0].components?.some((component) => component.value || component.image_url);
    const kept = isUntouched ? [] : pages;
    setPages([...kept, ...added]);
    setActivePage(kept.length);
  };

  const getImageSlotCount = (layoutId: number): number => {
    const categoryIndex = Math.floor(layoutId / 10);
    const layoutIndex = layoutId % 10;

    if (categoryIndex >= 0 && categoryIndex < layoutCategories.length) {
      const category = layoutCategories[categoryIndex];
      if (layoutIndex >= 0 && layoutIndex < category.layouts.length) {
        return category.layouts[layoutIndex]();
      }
    }
    return 4;
  };

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-screen bg-white">
        <RotatingLines
          visible={true}
          strokeColor="gray"
          strokeWidth="5"
          animationDuration="0.75"
          width="48"
          ariaLabel="rotating-lines-loading"
        />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col justify-center items-center h-screen bg-white">
        <p className="text-red-500 mb-4">{loadError}</p>
        <Button onClick={() => window.location.reload()}>Try Again</Button>
      </div>
    );
  }

  if (!projectData) {
    return (
      <div className="flex flex-col justify-center items-center h-screen bg-white">
        <p className="text-gray-500 mb-4">Project not found</p>
        <Button onClick={() => (window.location.href = "/")}>Go to Home</Button>
      </div>
    );
  }

  // page.layout is a position in availableLayouts, and so is the saved layoutId.
  const mapLayoutIdToLayout = (layoutId: number): Layout =>
    availableLayouts[layoutId] ?? availableLayouts[0];

  //@ts-expect-error : Not sure of the types
  const mappedPages: Page[] = pages.map((page, index) => ({
    guid: page.guid || `page-${index + 1}`,
    layout: mapLayoutIdToLayout(page.layout),
    components: page.components || availableLayouts[page.layout].components,
  }));

  return (
    <div className="flex flex-col min-h-screen w-full overflow-x-hidden">
      <Header isSignedIn={false} />
      <main className="stitch-landing flex-grow bg-gradient-to-b from-[var(--color-surface)] to-[var(--color-surface-container-low)] pb-20 pt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <section className="py-6 sm:py-8 md:py-12 flex flex-col md:grid md:grid-cols-2 gap-4 sm:gap-8 md:gap-12">
            <div className="space-y-3 sm:space-y-4">
              <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-bold text-gray-900 leading-tight">
                {projectData.projectName}
              </h1>
              <p className="text-gray-700 text-sm sm:text-base md:text-lg">
                {projectData.eventDescription}
              </p>
              <div className="flex flex-col sm:flex-row gap-2 sm:gap-4">
                <button
                  onClick={() => setShowVideoModal(true)}
                  className="bg-white border border-purple-600 text-purple-600 rounded-sm px-4 py-2.5 text-sm sm:text-base hover:shadow min-h-[44px] w-full sm:w-auto"
                  aria-label="Learn how it works"
                >
                  How it Works
                </button>
                <button
                  className="bg-purple-600 text-white rounded-sm px-4 py-2.5 text-sm sm:text-base hover:bg-purple-700 min-h-[44px] w-full sm:w-auto"
                  onClick={() => {
                    const layoutEditorSection = document.querySelector(
                      "#layout-editor-section"
                    );
                    if (layoutEditorSection) {
                      layoutEditorSection.scrollIntoView({
                        behavior: "smooth",
                      });
                    }
                  }}
                  aria-label="Contribute to the project"
                >
                  Contribute
                </button>
              </div>
            </div>
            <div className="w-full mt-16">
              {projectData.imageKey && (
                <Image
                  src={getImageUrl(projectData.imageKey) ?? ""}
                  alt="Event image"
                  width={600}
                  height={400}
                  className="w-full h-auto shadow-md object-cover"
                  sizes="(max-width: 768px) 100vw, 50vw"
                  priority
                />
              )}
            </div>
          </section>

          <ContributionStepper currentStep={1} className="mb-2" />
          <VideoModal
            isOpen={showVideoModal}
            onClose={() => setShowVideoModal(false)}
            videoSrc={videoSrc}
          />
          <section className="my-6 sm:my-8 md:my-16" id="layout-editor-section">
            <h2 className="text-xl sm:text-2xl md:text-3xl font-bold mb-4 sm:mb-6 text-gray-900">
              Contribute
            </h2>
            <ol className="text-gray-700 text-xs sm:text-sm md:text-base list-decimal list-inside mb-4 sm:mb-6">
              <li>
                Click <strong>Add text</strong> to share a favorite memory or a
                message.
              </li>
              <li>
                Click <strong>Add a photo</strong> to add a picture. If the page
                has no space for one, choose <strong>View other layouts</strong>{" "}
                first.
              </li>
              <li>
                Click a photo and choose <strong>Enhance</strong> to fix its
                light, tidy its background or restore an old print.
              </li>
            </ol>

            <PhotoSorter
              projectId={projectId}
              layouts={availableLayouts}
              onAddPages={addPhotoPages}
            />

            <PageNavigation
              pages={pages}
              activePage={activePage}
              setActivePage={setActivePage}
              addPage={addPage}
              handleDeletePage={handleDeletePage}
            />

            <div className="space-y-4 sm:space-y-6">
              <LayoutEditorPage
                projectId={projectId}
                //@ts-expect-error : Not sure of the types
                pages={mappedPages}
                //@ts-expect-error : Not sure of the types
                setPages={(newPages: Page[]) => {
                  const updatedPages: ExtendedPage[] = newPages.map((page, index) => {
                    const editorPage = page as ExtendedPage & { layout: Layout | number };
                    const layoutIndex = layoutIndexFromEditorLayout(editorPage.layout);
                    const previous = pages[index];

                    const syncedImages = imagesFromPhotoComponents(editorPage.components);
                    const previousImages = previous?.images ?? [null, null, null, null];
                    const mergedImages = syncedImages.map(
                      (url, i) => url ?? previousImages[i] ?? null
                    );

                    return {
                      guid:
                        editorPage.guid ||
                        previous?.guid ||
                        uuidv4(),
                      layout: layoutIndex,
                      images: mergedImages,
                      message:
                        editorPage.components?.find((comp) => comp.type === "paragraph")
                          ?.value ||
                        editorPage.components?.find((comp) => comp.type === "caption")?.value ||
                        editorPage.components?.find((comp) => comp.type === "heading")?.value ||
                        previous?.message ||
                        "",
                      components:
                        editorPage.components ??
                        cloneLayoutComponents(availableLayouts[layoutIndex].components),
                    };
                  });
                  setPages(updatedPages);
                  setActivePage((current) => {
                    if (newPages.length > pages.length) {
                      return newPages.length - 1;
                    }
                    return Math.min(current, Math.max(updatedPages.length - 1, 0));
                  });
                }}
                currentPageIndex={activePage}
                setCurrentPageIndex={setActivePage}
                availableLayouts={availableLayouts}
                handleFileUpload={handleFileUpload}
                handleRemoveImage={handleRemoveImage}
                handleEnhanced={handleEnhanced}
                uploading={uploading}
                error={error}
              />
            </div>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <TipsBox onNextClick={handleNextClick} isLoading={isSavingNext} />
        </div>
      </main>
      <SiteFooter />
      <LayoutPickerModal
        open={showLayoutModal}
        onClose={() => setShowLayoutModal(false)}
        onSelect={(layoutId: number) => {
          setPages((prev) => {
            const newPages = [...prev];
            const currentImages = [...newPages[activePage].images];
            const newSlotCount = getImageSlotCount(layoutId);
            newPages[activePage] = {
              layout: layoutId,
              images: [
                ...currentImages.slice(
                  0,
                  Math.min(currentImages.length, newSlotCount)
                ),
                ...Array(Math.max(0, newSlotCount - currentImages.length)).fill(
                  null
                ),
              ],
              message: newPages[activePage].message,
              components: availableLayouts[layoutId].components,
            };
            return newPages;
          });
          setShowLayoutModal(false);
        }}
        selectedLayout={pages[activePage].layout}
      />
      <SignatureEditModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        signature={signature}
        setSignature={setSignature}
      />
    </div>
  );
}
