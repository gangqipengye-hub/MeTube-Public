package cn.yingku.anime;

import java.util.ArrayList;
import java.util.List;

public class AnimeChapter {
    public String name;
    public List<Item> episodes = new ArrayList<>();
    public static class Item {
        public String name, pageUrl;
        public int index;
        public Item() {}
        public Item(String name, String pageUrl, int index) {
            this.name = name; this.pageUrl = pageUrl; this.index = index;
        }
    }
}
