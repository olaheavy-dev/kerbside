import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ErrorBoundary } from "next/dist/client/components/error-boundary";
import { type ReactNode, useState } from "react";

import { ErrorMessage } from "./error-message";

vi.mock("@/assets/recovery-car.webp", () => ({
  default: { src: "/recovery-car.webp", width: 1280, height: 720 },
}));

describe("the error page", () => {
  it("shows the server's reference, never the error's message", () => {
    const error = Object.assign(new Error("password=hunter2"), { digest: "1234567" });
    render(<ErrorMessage error={error} retry={() => {}} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Something went wrong");
    expect(screen.getByText("1234567")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("hunter2");
  });

  it("copes with a thrown value that isn't an Error", () => {
    render(<ErrorMessage error="just a string" retry={() => {}} />);
    expect(screen.queryByText(/Reference/)).not.toBeInTheDocument();
  });

  it("also offers the home page", () => {
    render(<ErrorMessage error={new Error("x")} retry={() => {}} />);
    expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
  });

  it("tries again when asked", () => {
    const retry = vi.fn();
    render(<ErrorMessage error={new Error("x")} retry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  describe("after Try again works", () => {
    function Page({ children }: { children: ReactNode }) {
      const [isBroken, setIsBroken] = useState(true);
      return isBroken ? (
        <ErrorMessage error={new Error("x")} retry={() => setIsBroken(false)} />
      ) : (
        <main>{children}</main>
      );
    }
    const tryAgain = () => {
      const button = screen.getByRole("button", { name: "Try again" });
      button.focus();
      fireEvent.click(button);
    };

    it("moves the focus to the page's heading, not to the start of the page", async () => {
      render(
        <>
          <main style={{ display: "none" }}>
            <h1>An earlier page</h1>
          </main>
          <Page>
            <h1>Check a garage quote</h1>
          </Page>
        </>,
      );
      tryAgain();
      const heading = await screen.findByRole("heading", { name: "Check a garage quote" });
      await waitFor(() => expect(heading).toHaveFocus());
    });

    describe("on a page that is still loading", () => {
      function SlowPage({ isLoaded }: { isLoaded: boolean }) {
        return (
          <Page>
            {isLoaded ? <h1>2025 Kia Picanto</h1> : <p>Getting the records</p>}
            <a href="/quote">Garage quote</a>
          </Page>
        );
      }

      it("waits in the main part, then goes to the heading", async () => {
        const { rerender } = render(<SlowPage isLoaded={false} />);
        tryAgain();
        await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
        const focus = vi.spyOn(HTMLElement.prototype, "focus");
        rerender(<SlowPage isLoaded />);
        await waitFor(() => expect(screen.getByRole("heading")).toHaveFocus());
        expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
        focus.mockRestore();
      });

      it("does not take the focus back from a person who has moved on", async () => {
        const { rerender } = render(<SlowPage isLoaded={false} />);
        tryAgain();
        await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
        screen.getByRole("link").focus();
        rerender(<SlowPage isLoaded />);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        expect(screen.getByRole("link")).toHaveFocus();
      });
    });

    it("goes to the message again when the page breaks again, with Next.js's own retry", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      let triesLeft = 2;
      function Breaks() {
        if (triesLeft > 0) throw new Error("x");
        return (
          <main>
            <h1>It works</h1>
          </main>
        );
      }
      render(
        <ErrorBoundary errorComponent={ErrorMessage}>
          <Breaks />
        </ErrorBoundary>,
      );
      triesLeft = 1;
      tryAgain();
      await waitFor(() => expect(screen.getByText("Something went wrong")).toHaveFocus());
      triesLeft = 0;
      tryAgain();
      await waitFor(() => expect(screen.getByText("It works")).toHaveFocus());
    });

    it("leaves the focus where the page itself put it", async () => {
      render(
        <Page>
          <h1>Your car</h1>
          <input aria-label="Plate" autoFocus />
        </Page>,
      );
      tryAgain();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      expect(screen.getByLabelText("Plate")).toHaveFocus();
    });
  });
});
