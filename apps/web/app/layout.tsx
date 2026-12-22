import { Languages } from "./locale";
import Release from "./release";
import "./style.css";
export const metadata = { title: "Vayal Fresh | Farm to Door" };
export default function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body>
				<Languages>
					<Release />
					{children}
				</Languages>
			</body>
		</html>
	);
}
