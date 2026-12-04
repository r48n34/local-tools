import { Container } from "@mantine/core";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { IconArrowUpRight } from "@tabler/icons-react";
import { Helmet } from "react-helmet-async";

import { categoryList } from "../data/routeData";
import { groupByCategory } from "../data/toolGroups";
import type { CategoryName } from "../data/toolGroups";
import classes from "./HomePage.module.css";

type HomeTab = "All" | CategoryName;

const homeTools = categoryList.filter((v) => v.displayAtHome);
const tabs: HomeTab[] = ["All", ...groupByCategory(homeTools).map((group) => group.name)];

function HomePage() {
    const navigate = useNavigate();
    const [activeCategory, setActiveCategory] = useState<HomeTab>("All");

    const tools =
        activeCategory === "All"
            ? homeTools
            : homeTools.filter((v) => v.categories === activeCategory);

    return (
        <>
            <Helmet>
                <title>Home | Local Tools</title>
            </Helmet>

            <Container size="lg" className={classes.page} px={{ base: "md", sm: "lg" }}>
                <header>
                    <h1 className={classes.title}>Local Tools</h1>
                    <p className={classes.subtitle}>
                        Collections of web based tools, no server uploading. Privacy,
                        efficiency, free, open sources.
                    </p>
                </header>

                <div className={classes.tabs} role="group" aria-label="Filter tools by category">
                    {tabs.map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            className={classes.tab}
                            data-active={activeCategory === tab}
                            aria-pressed={activeCategory === tab}
                            onClick={() => setActiveCategory(tab)}
                        >
                            {tab}
                        </button>
                    ))}
                </div>

                <div className={classes.grid} key={activeCategory}>
                    {tools.map((v, index) => {
                        const href = `/${v.link}`;

                        return (
                            <a
                                key={v.link}
                                href={href}
                                className={classes.card}
                                aria-label={`Open ${v.labels}`}
                                style={{
                                    animationDelay: `${Math.min(index, 11) * 30}ms`,
                                }}
                                onClick={(e) => {
                                    if (
                                        e.metaKey ||
                                        e.ctrlKey ||
                                        e.shiftKey ||
                                        e.altKey ||
                                        e.button !== 0
                                    ) {
                                        return;
                                    }
                                    e.preventDefault();
                                    navigate(href);
                                }}
                            >
                                <div className={classes.tile}>
                                    <v.icon
                                        className={classes.tileIcon}
                                        stroke={1.15}
                                        aria-hidden="true"
                                    />

                                    <span className={classes.openBtn} aria-hidden="true">
                                        <IconArrowUpRight size={16} stroke={1.6} />
                                    </span>
                                </div>

                                <h2 className={classes.cardTitle}>{v.labels}</h2>
                                <p className={classes.cardDesc}>{v.desc}</p>

                                <ul className={classes.tags}>
                                    {v.tags.slice(0, 2).map((tag) => (
                                        <li key={tag} className={classes.tag}>
                                            {tag}
                                        </li>
                                    ))}
                                </ul>
                            </a>
                        );
                    })}
                </div>
            </Container>
        </>
    );
}

export default HomePage;
