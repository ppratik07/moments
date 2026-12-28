import { BookOpen } from "lucide-react";
export const Footer: React.FC = () => {
    return (
        <footer className="bg-white border-t border-border mt-6 pt-12 pb-6">
            <div className="container mx-auto px-4">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-8 text-center md:text-left">
                    <div>
                        <div className="flex items-center gap-2 mb-4">
                            <BookOpen className="h-6 w-6 text-primary" />
                            <span className="text-lg font-bold">MemoryLane</span>
                        </div>
                        <p className="text-sm text-muted-foreground mb-4">
                            Create beautiful collaborative memory books for life&apos;s special moments.
                        </p>
                    </div>
                    <div>
                        <h3 className="font-semibold mb-4">Company</h3>
                        <ul className="space-y-2">
                            <li>
                                <a href="/about" className="text-sm text-muted-foreground hover:text-primary">
                                    About
                                </a>
                            </li>
                            <li><a href="/faqs" className="text-sm text-muted-foreground hover:text-primary">FAQs</a></li>
                        </ul>
                    </div>

                    <div>
                        <h3 className="font-semibold mb-4">Support</h3>
                        <ul className="space-y-2">
                            <li><a href="/privacy-policy" className="text-sm text-muted-foreground hover:text-primary">Privacy Policy</a></li>
                            <li><a href="/terms-and-conditions" className="text-sm text-muted-foreground hover:text-primary">Terms and Conditions</a></li>
                        </ul>
                    </div>
                </div>

                <div className="border-t border-border mt-12 pt-6 flex flex-col md:flex-row justify-between items-center">
                    <p className="text-sm text-muted-foreground">
                        © {new Date().getFullYear()} MemoryLane. All rights reserved.
                    </p>
                </div>
            </div>
        </footer>
    );
}