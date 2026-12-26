import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
