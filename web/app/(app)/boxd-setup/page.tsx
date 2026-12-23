import Setup from "../dashboard/self-host/setup";

export const metadata = {
  title: "Self-host Envi on Boxd",
  description: "Deploy Envi in your Boxd account without an Envi Cloud login.",
};

export default function BoxdSetup() {
  return <Setup email="" />;
}
